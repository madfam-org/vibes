// SPDX-License-Identifier: AGPL-3.0-only
// Source-assisted synthesis. All channels keep their own phase and share one gain.
'use strict';

const bins = 4096;
const hop = 1024;
const tau = Math.PI * 2;
const cos = Float64Array.from({length: bins}, (_, k) => Math.cos(tau * k / bins));
const sin = Float64Array.from({length: bins}, (_, k) => Math.sin(tau * k / bins));
const hann = cos.map(x => (1 - x) / 2);
const reverse = new Uint16Array(bins);
for (let i = 1; i < bins; i++) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * bins / 2);

// In-place radix-2 transform. Inverse scaling is folded into overlap-add.
function transform(real, imag, sign) {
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

function splitBands(samples, modes, rate, offset = 0) {
  // A smooth, symmetric passband around each resolved mode. Broaden short decays
  // and high partials slightly. Take the union so adjacent modes never add twice.
  const mask = new Float64Array(bins);
  for (const {hz, t60_s} of modes) {
    const width = Math.max(1.5 * rate / bins, 0.012 * hz, Math.log(1000) / (Math.PI * t60_s));
    for (let k = 0; k <= bins / 2; k++) {
      const distance = (k * rate / bins - hz) / width;
      const weight = 1 / (1 + distance ** 4);
      mask[k] = mask[(bins - k) % bins] = Math.max(mask[k], weight);
    }
  }
  const resonances = new Float64Array(samples.length);
  const texture = new Float64Array(samples.length);
  const real = new Float64Array(bins), imag = new Float64Array(bins);
  // Four overlapping Hann windows sum to 1.5 after analysis and synthesis.
  // Leading and trailing padded frames include the full attack and decay.
  for (let start = hop - bins; start < samples.length; start += hop) {
    const lo = Math.max(0, -start), hi = Math.min(bins, samples.length - start);
    real.fill(0); imag.fill(0);
    for (let i = lo; i < hi; i++) real[i] = (samples[start + i] - offset) * hann[i];
    transform(real, imag, -1);
    for (let k = 0; k < bins; k++) {
      // Pack two real inverses as A + iB, preserving both complex spectra.
      const a = mask[k], b = 1 - a, x = real[k], y = imag[k];
      real[k] = x * a - y * b;
      imag[k] = y * a + x * b;
    }
    transform(real, imag, 1);
    for (let i = lo; i < hi; i++) {
      const scale = hann[i] / (1.5 * bins);
      resonances[start + i] += real[i] * scale;
      texture[start + i] += imag[i] * scale;
    }
  }
  // Keep the constant term separate so it cannot ring at the edges of a
  // padded frame. Recombination can still reproduce the original PCM.
  return {resonances, texture, offset};
}

function combineBands({resonances, texture, offset = 0}, mix, centered = false) {
  const signal = new Float32Array(resonances.length);
  const bias = centered ? 0 : offset;
  for (let i = 0; i < signal.length; i++) signal[i] = resonances[i] + mix * texture[i] + bias;
  return signal;
}

// Read the verified pack's canonical PCM header. Never let decodeAudioData downmix
// or resample a clip before spectral analysis. RIFF INFO follows the PCM payload.
function readPCM(buffer, item) {
  const view = new DataView(buffer);
  const frames = item.end_frame - item.start_frame;
  const count = item.channels, bytes = item.bits / 8;
  if (buffer.byteLength !== item.bytes || buffer.byteLength < 44
      || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645
      || view.getUint32(12) !== 0x666d7420 || view.getUint32(16, true) !== 16
      || view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== count
      || ![1, 2].includes(count) || ![2, 3].includes(bytes)
      || item.rate_hz !== 44100 || view.getUint32(24, true) !== item.rate_hz
      || view.getUint16(32, true) !== bytes * count || view.getUint16(34, true) !== item.bits
      || view.getUint32(36) !== 0x64617461 || frames < 1 || frames > 4 * item.rate_hz
      || view.getUint32(40, true) !== frames * count * bytes
      || buffer.byteLength < 44 + frames * count * bytes) {
    throw Error('The excerpt does not match its credited format.');
  }
  const channels = Array.from({length:count}, () => new Float32Array(frames));
  for (let i = 0, pos = 44; i < frames; i++) {
    for (let c = 0; c < count; c++, pos += bytes) {
      const sample = bytes === 2 ? view.getInt16(pos, true) / 32768
        : (view.getInt16(pos + 1, true) * 256 + view.getUint8(pos)) / 8388608;
      channels[c][i] = sample;
    }
  }
  return channels;
}

// Inspect the native samples before gain or resampling. Count consecutive
// hits on the same signed PCM limit separately in each channel. A full-scale
// sample by itself is common in normalized recordings.
function sourceQuality(channels, bits) {
  const top = 1 - 2 ** (1 - bits);
  let longestRun = 0;
  const offsets = channels.map(samples => {
    const sums = new Float64Array(8);
    let total = 0, power = 0, run = 0;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      if (x === -1 || x === top) {
        run = samples[i-1] === x ? run + 1 : 1;
        longestRun = Math.max(longestRun, run);
      } else run = 0;
      sums[Math.floor(8 * i / samples.length)] += x;
      total += x;
      power += x * x;
    }
    // Only remove a substantial, persistent bias. A bass wave or one loud
    // transient can skew the overall mean without a consistent polarity.
    const mean = total / samples.length;
    return mean * mean > 0.01 * power / samples.length && sums.every(x => x * mean > 0)
      ? mean : 0;
  });
  return {offsets, longestRun};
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

function renderTake(take, rate, ratio, mix, original) {
  if (original) ratio = 1;
  if (!Number.isFinite(rate) || rate < 8000 || rate > 192000
      || !Number.isFinite(ratio) || ratio < 0.25 || ratio > 4
      || !Number.isFinite(mix) || mix < 0 || mix > 1) {
    throw RangeError('Choose a frequency between ¼ and 4 times the reference, or try Graph only.');
  }
  if (!take.quality) {
    const quality = sourceQuality(take.channels, take.bits);
    const reference = take.channels.map((channel, i) => {
      const offset = quality.offsets[i];
      return offset ? channel.map(x => x - offset) : channel;
    });
    Object.assign(take, {quality, reference, gain:level(reference)});
  }
  const step = take.rate * ratio / rate;
  const length = take.channels[0].length;
  const frames = Math.min(Math.floor(4 * rate), Math.round(length / step));
  const span = Math.min(length, Math.ceil(frames * step));
  const start = focusStart(take.reference, span, take.rate);
  if (!original && !take.bands) {
    take.bands = take.channels.map((channel, i) =>
      splitBands(channel, take.modes, take.rate, take.quality.offsets[i]));
  }
  const result = take.reference.map((channel, i) =>
    resample(original ? channel : combineBands(take.bands[i], mix, true), step, frames, start));
  return monitor(result, rate, take.gain);
}

// Inspect the actual device-rate buffer. Sum channel powers, never the
// waveforms: a stereo pair in opposite phase must remain visible.
function inspectSignal(channels, rate) {
  const length = channels[0].length;
  const width = Math.min(360, Math.max(2, Math.ceil(length / (0.01 * rate))));
  const height = 144;
  const high = Math.min(20000, rate / 2);
  const powers = new Float32Array(width * height);
  const frames = [];
  const real = new Float64Array(bins), imag = new Float64Array(bins);
  const energy = new Float64Array(bins / 2 + 1);
  const last = Math.floor(high * bins / rate);
  let maximum = 0;
  for (let column = 0; column < width; column++) {
    const at = Math.round((length - 1) * column / (width - 1));
    const start = at - bins / 2;
    const lo = Math.max(0, -start), hi = Math.min(bins, length - start);
    energy.fill(0);
    let sum = 0;
    for (const samples of channels) {
      real.fill(0); imag.fill(0);
      for (let i = lo; i < hi; i++) {
        const value = samples[start + i];
        sum += value * value;
        real[i] = value * hann[i];
      }
      transform(real, imag, -1);
      for (let k = 1; k <= last; k++) energy[k] += real[k] ** 2 + imag[k] ** 2;
    }
    let peak = Math.ceil(20 * bins / rate);
    for (let k = peak + 1; k <= last; k++) if (energy[k] > energy[peak]) peak = k;
    const rms = sum / ((hi - lo) * channels.length);
    frames.push({time:at/rate, hz:energy[peak] > 0 ? peak * rate / bins : 0,
      db:rms > 0 ? 10 * Math.log10(rms) : null});
    for (let y = 0; y < height; y++) {
      const lower = high * (20 / high) ** ((y + 1) / height);
      const upper = high * (20 / high) ** (y / height);
      const startBin = Math.max(1, Math.round(lower * bins / rate));
      const endBin = Math.min(last, Math.round(upper * bins / rate));
      let value = 0;
      for (let k = startBin; k <= endBin; k++) value = Math.max(value, energy[k]);
      powers[y * width + column] = value;
      maximum = Math.max(maximum, value);
    }
  }
  const pixels = Uint8ClampedArray.from(powers, power =>
    power > 0 ? 255 * (1 + 10 * Math.log10(power / maximum) / 72) : 0);
  return {frames, high, width, height, pixels, resolution:rate/bins};
}

// Node uses exactly the worker code for pack-wide signal tests.
if (typeof module !== 'undefined') {
  module.exports = {readPCM, sourceQuality, splitBands, combineBands, resample, level, monitor, renderTake, inspectSignal};
}
