// SPDX-License-Identifier: AGPL-3.0-only

// Hand-authored studies describe their excitation through family and tags.
// Keep this optional performance of a single gesture outside the response and bank.
function excitationFor(study, rate, frames) {
  const tags = new Set(study?.tags);
  const has = (...names) => names.some(name => tags.has(name));
  const voice = study?.family === 'voices';
  const animal = study?.family === 'animals';
  const weather = has('wind','surf','storm') && study?.family === 'nature';
  const sustained = voice || animal || weather || has('bow','flute');
  const pressure = sustained ? new Float32Array(frames) : null;
  const bend = sustained ? new Float32Array(frames) : null;
  const flutter = voice || has('flute','bow','wolf') ? 0.004 : animal ? 0.007 : 0.001;
  const pulse = study?.pulse_hz || 0;
  const vibrato = pulse > 3 && pulse < 8 ? pulse : 4.7;
  const interrupted = has('trill','croak','cricket');
  if (sustained) {
    // Vary a shared drive across the partials. Preserve the authored pitch
    // sweep, T60 after release, and phase continuity through each pressure cycle.
    for (let i = 0; i < frames; i++) {
      const u = i / frames, t = 2 * Math.PI * i / rate;
      const drift = Math.sin(1.19*t) + 0.42*Math.sin(3.71*t + 0.9) + 0.18*Math.sin(9.17*t);
      bend[i] = flutter * (0.45*drift + Math.min(1, 5*u)*Math.sin(vibrato*t));
      let drive = (weather ? 0.65 : 0.86) + (weather ? 0.27 : 0.095) * drift;
      if (interrupted) drive *= 0.62 + 0.38 * Math.cos(pulse * t);
      pressure[i] = Math.max(0, drive) * Math.min(1, (1-u) / 0.38);
    }
  }
  const bursts = has('rain') ? 13 : has('ember') ? 6 : has('ice','storm','brook') ? 4
    : has('cave') ? 2 : 0;
  return {pressure, bend, sustained, bursts, cave:has('cave'),
    contact:has('pluck') ? 0.24 : has('skin','wood','tine','bowl') ? 0.4 : bursts ? 0.18 : 0,
    contactFrames:rate * (has('skin','pluck') ? 0.012 : 0.005)};
}

function scatter(samples, gesture) {
  // Irregular, progressively darker arrivals of the same excited resonances.
  const dry = samples.slice();
  let seed = 613;
  for (let j = 0; j < gesture.bursts; j++) {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
    const random = seed / 4294967296;
    const at = gesture.cave ? 0.114 * (j + 1) : 0.83 * (j + 0.25 + 0.7 * random) / gesture.bursts;
    const gain = gesture.cave ? 0.34 ** (j + 1) : (0.26 + 0.57 * random) * (1 - at * 0.55);
    const cutoff = 0.76 - 0.45 * at;
    let state = 0;
    for (let i = Math.round(samples.length * at), k = 0; i < samples.length; i++, k++) {
      state += cutoff * (dry[k] - state);
      samples[i] += gain * state;
    }
  }
}

// Mono audition of a resolved response. No AudioContext, clock or shared random state.
function previewSamples(response, study, sampleRate, articulated = false) {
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
  const ceiling = Math.min(20000, (0.46 * sampleRate - pulse) / (articulated ? 1.015 : 1));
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
  const gesture = articulated ? excitationFor(study, sampleRate, frames) : null;
  const sustained = gesture?.sustained;
  const contact = gesture?.contact || 0;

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
    const replenishment = mode.gain * (1-decay);

    // Drive a damped resonator at the same instantaneous frequency with seeded
    // noise. The bandwidth follows the mode's initial frequency. Compensate for
    // damping so long-lived resonators do not dominate the noise mix.
    let seed = Math.imul(index + 1, 0x9e3779b9);
    let nx = 0, ny = 0;
    const pole = Math.exp(-0.12 * step);
    const drive = Math.sqrt(3 * (1 - pole * pole));
    for (let i = 0; i < frames; i++) {
      const burst = contact ? contact * Math.max(0, 1 - i / gesture.contactFrames) : 0;
      const mix = noise + burst * (1-noise);
      samples[i] += gain * ((1 - mix) * y + mix * ny);
      gain *= decay;
      let rx = dx, ry = dy;
      if (sustained) {
        gain += replenishment * gesture.pressure[i];
        const extra = (step + i * slope) * gesture.bend[i];
        const cos = Math.cos(extra), sin = Math.sin(extra);
        rx = dx*cos - dy*sin; ry = dy*cos + dx*sin;
      }
      const next = x * rx - y * ry;
      y = x * ry + y * rx;
      x = next;
      if (mix) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const nextNoise = pole * (nx * rx - ny * ry) + drive * seed / 2147483648;
        ny = pole * (nx * ry + ny * rx);
        nx = nextNoise;
      }
      if (slope) {
        const nextStep = dx * turnX - dy * turnY;
        dy = dx * turnY + dy * turnX;
        dx = nextStep;
      }
    }
  }

  if (gesture?.bursts) scatter(samples, gesture);
  // T60 starts at excitation, as in the reference renderer. Preserve relative
  // levels, scaling only down when a noise transient exceeds the peak budget.
  const attack = bounded(response?.attack_ms, 0.1, 50, 5) * sampleRate / 1000;
  const fade = sustained ? frames * 0.14 : 0.01 * sampleRate;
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

if (typeof module !== 'undefined') module.exports = {previewSamples};
