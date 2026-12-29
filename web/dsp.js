// SPDX-License-Identifier: AGPL-3.0-only
// Shared transforms, band-limited rate conversion and level monitoring.
'use strict';

const VibesDSP = (() => {
  const tau = Math.PI * 2;
  function transformPlan(bins) {
    const cos = Float64Array.from({length: bins}, (_, k) => Math.cos(tau * k / bins));
    const sin = Float64Array.from({length: bins}, (_, k) => Math.sin(tau * k / bins));
    const hann = cos.map(x => (1 - x) / 2);
    const reverse = new Uint16Array(bins);
    for (let i = 1; i < bins; i++) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * bins / 2);
    return {bins, cos, sin, hann, reverse};
  }

  // In-place radix-2 transform. Inverse scaling is folded into overlap-add.
  function transform(real, imag, sign, {bins, cos, sin, reverse}) {
    for (let i = 1; i < bins; i++) {
      const j = reverse[i];
      if (j <= i) continue;
      const x = real[i], y = imag[i];
      real[i] = real[j]; imag[i] = imag[j];
      real[j] = x; imag[j] = y;
    }
    for (let half = 1; half < bins; half *= 2) {
      const stride = bins / (2 * half);
      for (let block = 0; block < bins; block += 2 * half) {
        for (let i = block, k = 0; i < block + half; i++, k += stride) {
          const j = i + half;
          const x = real[j] * cos[k] - sign * imag[j] * sin[k];
          const y = imag[j] * cos[k] + sign * real[j] * sin[k];
          real[j] = real[i] - x; imag[j] = imag[i] - y;
          real[i] += x; imag[i] += y;
        }
      }
    }
  }

  // Symmetric low-pass kernel with a 192-sample minimum span. Reduce the bandwidth
  // before speeding up or downsampling. Interpolate adjacent fractional delays.
  let lastKernel;
  function kernelFor(step) {
    const band = Math.min(1, 1 / step);
    if (lastKernel?.step === step) return lastKernel;
    // Normal device rates (including 44.1 → 48 kHz) repeat a short rational
    // cycle. Precompute every exact fractional offset for those conversions.
    let cycle = 1;
    while (cycle <= 640 && !Number.isInteger(step * cycle)) cycle++;
    const exact = cycle <= 640;
    const phases = exact ? cycle : 512;
    const radius = Math.ceil(96 / band);
    const size = 2 * radius;
    const taps = new Float64Array((phases + 1) * size);
    for (let p = 0; p <= phases; p++) {
      let total = 0;
      for (let j = 0; j < size; j++) {
        const t = Math.PI * (j + 1 - radius - p / phases);
        const a = t / radius;
        const window = 0.35875 + 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a)
          + 0.01168 * Math.cos(3 * a);
        const sinc = t ? Math.sin(t * band * 0.95) / t : band * 0.95;
        taps[p * size + j] = window * sinc;
        total += window * sinc;
      }
      for (let j = 0; j < size; j++) taps[p * size + j] /= total;
    }
    return lastKernel = {step, radius, size, taps, exact, phases};
  }

  function resample(samples, step, frames, start = 0) {
    if (step === 1) return samples.slice(start, start + frames);
    const {size, radius, taps, exact, phases} = kernelFor(step);
    const out = new Float32Array(frames);
    if (exact) {
      const stride = step * phases;
      for (let i = 0; i < frames; i++) {
        const pos = i * stride;
        const base = (pos % phases) * size;
        const first = start + Math.floor(pos / phases) - radius + 1;
        const high = Math.min(size, samples.length - first);
        let sum = 0;
        for (let j = Math.max(0, -first); j < high; j++) sum += samples[first + j] * taps[base + j];
        out[i] = sum;
      }
      return out;
    }
    for (let i = 0; i < frames; i++) {
      const position = start + i * step, index = Math.floor(position);
      const p = phases * (position - index), k = Math.floor(p), weight = p - k;
      const base = k * size, first = index - radius + 1;
      const high = Math.min(size, samples.length - first);
      let sum = 0;
      for (let j = Math.max(0, -first); j < high; j++) {
        const a = taps[base + j];
        sum += samples[first + j] * (a + weight * (taps[base + size + j] - a));
      }
      out[i] = sum;
    }
    return out;
  }

  // Find the strongest 10 ms if slowing a long excerpt would push an attack
  // outside the four-second lab preview. Keep the same offset for both channels.
  function focusStart(channels, span, rate) {
    if (span >= channels[0].length) return 0;
    const step = Math.round(rate / 100);
    let best = 0, peak = 0;
    for (let i = 0; i < channels[0].length; i += step) {
      let energy = 0;
      for (const channel of channels) {
        for (let j = i; j < Math.min(i + step, channel.length); j++) energy += channel[j] ** 2;
      }
      if (energy > peak) { best = i; peak = energy; }
    }
    return Math.max(0, Math.min(channels[0].length - span, best - Math.round(span / 4)));
  }

  function level(channels) {
    let peak = 0, power = 0;
    for (const channel of channels) {
      for (let i = 0; i < channel.length; i++) {
        const value = channel[i];
        peak = Math.max(peak, Math.abs(value));
        power += value * value;
      }
    }
    const rms = Math.sqrt(power / (channels[0].length * channels.length));
    if (!Number.isFinite(peak) || peak < 1e-7) throw Error('No signal in this range. Try another frequency.');
    return Math.min(0.125 / peak, 0.025 / rms);
  }

  function monitor(channels, rate, gain) {
    // Common stereo gain. A sub-millisecond onset taper keeps percussion intact.
    const scale = Math.min(gain, level(channels));
    const attack = Math.max(1, Math.round(0.0005 * rate));
    const tail = Math.round(0.005 * rate);
    for (const channel of channels) {
      const end = channel.length - 1;
      for (let i = 0; i <= end; i++) {
        const edge = Math.min(i / attack, (end - i) / tail);
        channel[i] *= scale * (edge < 1 ? (1 - Math.cos(Math.PI * edge)) / 2 : 1);
      }
      channel[0] = channel[end] = 0;
    }
    return channels;
  }

  return {transformPlan, transform, resample, focusStart, level, monitor};
})();

if (typeof module !== 'undefined') module.exports = VibesDSP;
