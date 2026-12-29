// SPDX-License-Identifier: AGPL-3.0-only

// Mono audition of a resolved response. No AudioContext, clock or shared random state.
function previewSamples(response, study, sampleRate) {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
    throw new RangeError('Preview sample rate must be between 8 and 192 kHz.');
  }
  const bounded = (value, low, high, fallback) =>
    Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;
  const ratio = bounded(study?.end_ratio, 0.4, 2.5, 1);
  const noise = bounded(study?.noise, 0, 1, 0);
  const pulse = bounded(study?.pulse_hz, 0, 50, 0);
  const depth = bounded(study?.depth, 0, 1, 0);
  const tau = 2 * Math.PI;
  // Leave room below Nyquist for the pulse sidebands. Check both ends of each
  // linear sweep so a rising partial cannot fold back into the audible band.
  const ceiling = Math.min(20000, 0.46 * sampleRate - pulse);
  const modes = (Array.isArray(response?.modes) ? response.modes.slice(0, 32) : [])
    .filter(m => Number.isFinite(m?.hz) && m.hz >= 20 && m.hz <= ceiling
      && m.hz * ratio >= 20 && m.hz * ratio <= ceiling
      && Number.isFinite(m.gain) && m.gain > 0 && m.gain <= 1
      && Number.isFinite(m.t60_s) && m.t60_s >= 0.06 && m.t60_s <= 8);
  const tail = Math.min(4, Math.max(0.2, ...modes.map(m => m.t60_s)));
  const duration = bounded(study?.duration_s, 0.2, 4, tail);
  const frames = Math.round(duration * sampleRate);
  const samples = new Float32Array(frames);
  if (!modes.length) return samples;

  for (const [index, mode] of modes.entries()) {
    // Each sample advances by the average frequency across its interval.
    // Rotating the step itself gives a linear sweep without trig per partial per sample.
    const step = tau * mode.hz / sampleRate;
    const slope = step * (ratio - 1) / (frames - 1);
    const turnX = Math.cos(slope), turnY = Math.sin(slope);
    let dx = Math.cos(step + slope / 2), dy = Math.sin(step + slope / 2);
    let x = 1, y = 0;
    let gain = mode.gain;
    const decay = Math.exp(Math.log(0.001) / (mode.t60_s * sampleRate));

    // Drive a damped resonator at the same instantaneous frequency with seeded
    // noise. The bandwidth follows the mode's initial frequency. Compensate for
    // damping so long-lived resonators do not dominate the noise mix.
    let seed = Math.imul(index + 1, 0x9e3779b9);
    let nx = 0, ny = 0;
    const pole = Math.exp(-0.12 * step);
    const drive = Math.sqrt(3 * (1 - pole * pole));
    for (let i = 0; i < frames; i++) {
      samples[i] += gain * ((1 - noise) * y + noise * ny);
      gain *= decay;
      const next = x * dx - y * dy;
      y = x * dy + y * dx;
      x = next;
      if (noise) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const nextNoise = pole * (nx * dx - ny * dy) + drive * seed / 2147483648;
        ny = pole * (nx * dy + ny * dx);
        nx = nextNoise;
      }
      if (slope) {
        const nextStep = dx * turnX - dy * turnY;
        dy = dx * turnY + dy * turnX;
        dx = nextStep;
      }
    }
  }

  // T60 starts at excitation, as in the reference renderer. Preserve relative
  // levels, scaling only down when a noise transient exceeds the peak budget.
  const attack = bounded(response?.attack_ms, 0.1, 50, 5) * sampleRate / 1000;
  const fade = 0.01 * sampleRate;
  let peak = 1;
  for (let i = 0; i < frames; i++) {
    const envelope = Math.min(1, i / attack, (frames - 1 - i) / fade);
    const modulation = pulse && depth ? 1 - depth * (1 - Math.cos(tau * pulse * i / sampleRate)) / 2 : 1;
    samples[i] *= envelope * modulation;
    peak = Math.max(peak, Math.abs(samples[i]));
  }
  const level = 0.125 / peak;
  for (let i = 0; i < frames; i++) samples[i] *= level;
  samples[0] = samples[frames - 1] = 0;
  return samples;
}
