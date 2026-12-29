// SPDX-License-Identifier: AGPL-3.0-only
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const page = {Float32Array};
vm.runInNewContext(readFileSync(join(__dirname, 'web/preview.js'), 'utf8'), page);
const {previewSamples} = page;
const rate = 24000;
const mode = Object.freeze({hz: 440, gain: 0.9, t60_s: 0.8});
const response = Object.freeze({
  fundamental_hz: mode.hz, attack_ms: 5, modes: Object.freeze([mode])
});

function check(samples, frames) {
  assert.ok(samples instanceof Float32Array);
  assert.equal(samples.length, frames);
  assert.equal(samples[0], 0);
  assert.equal(samples[frames - 1], 0);
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  assert.ok(peak > 0.001 && peak <= 0.125, 'audible, finite and within the peak budget');
}

test('without study metadata the attack, phase and T60 match a scaled modal response', () => {
  const samples = previewSamples(response, undefined, rate);
  check(samples, 19200);
  for (const i of [11, 120, 195, 1000, 5000, 12500, 19120]) {
    const t = i / rate;
    const envelope = Math.min(1, i / 120, (samples.length - 1 - i) / 240);
    const expected = 0.125 * envelope * mode.gain * Math.sin(2 * Math.PI * mode.hz * t)
      * 0.001 ** (t / mode.t60_s);
    assert.ok(Math.abs(samples[i] - expected) < 1e-7);
  }
});

test('a linear pitch sweep integrates the instantaneous frequency', () => {
  for (const ratio of [0.4, 2.5]) {
    const samples = previewSamples(response, {duration_s: 0.25, end_ratio: ratio}, rate);
    check(samples, 6000);
    for (const i of [267, 2387, 5411]) {
      const t = i / rate;
      const cycles = mode.hz * t * (1 + (ratio - 1) * i / (2 * (samples.length - 1)));
      const expected = 0.125 * mode.gain * Math.sin(2 * Math.PI * cycles) * 0.001 ** (t / mode.t60_s);
      assert.ok(Math.abs(samples[i] - expected) < 1e-7);
    }
  }
});

test('pulse depth shapes the envelope without changing the sample count', () => {
  const steady = previewSamples(response, null, rate);
  const pulsed = previewSamples(response, {depth: 1, pulse_hz: 25}, rate);
  assert.ok(Math.abs(steady[480]) > 0.05);
  assert.equal(Math.abs(pulsed[480]), 0);
  assert.equal(pulsed[960], steady[960]);
  assert.deepEqual(previewSamples(response, {depth: 0, pulse_hz: 50}, rate), steady);
});

test('seeded noise, sweeps and pulses give distinct repeatable auditions', () => {
  const studies = [
    {noise: 1},
    {noise: 0, end_ratio: 1.02},
    {noise: 0.25, depth: 0.2, pulse_hz: 5},
    {noise: 0.4, end_ratio: 1.8, depth: 0.8, pulse_hz: 18}
  ];
  const rendered = studies.map(study => {
    const input = Object.freeze({...study, duration_s: 0.2});
    const samples = previewSamples(response, input, 44100);
    check(samples, 8820);
    assert.deepEqual(previewSamples(response, input, 44100), samples);
    return samples;
  });
  for (let i = 0; i < rendered.length; i++) {
    for (let j = 0; j < i; j++) assert.notDeepEqual(rendered[i], rendered[j]);
  }
  // Filtered excitation at 440 Hz is correlated across adjacent samples.
  const noise = rendered[0];
  let energy = 0, correlation = 0;
  for (let i = 1; i < noise.length; i++) {
    energy += noise[i] ** 2;
    correlation += noise[i] * noise[i-1];
  }
  assert.ok(correlation / energy > 0.9);
});

test('inaudible and invalid modes are silent and cannot poison a valid mode', () => {
  const bad = [null, {hz: 330}, {...mode, gain: NaN}, {...mode, t60_s: 0},
    ...[0, 15, 12000, 18000, Infinity].map(hz => ({...mode, hz}))];
  const study = {duration_s: 0.2, noise: 0.5};
  const silent = previewSamples({...response, modes: bad}, study, rate);
  assert.deepEqual(silent, new Float32Array(4800));
  const mixed = previewSamples({...response, modes: [...bad, mode]}, study, rate);
  assert.deepEqual(mixed, previewSamples(response, study, rate));
  const high = {...response, modes: [{...mode, hz: 7000}]};
  assert.ok(previewSamples(high, {end_ratio: 2}, rate).every(x => x === 0));
});

test('cost and output remain bounded at parameter limits', () => {
  const loud = {...response, modes: Array(100).fill({...mode, gain: 1})};
  const clipped = {duration_s: 30, pulse_hz: 1000, end_ratio: 5, depth: 4, noise: 2};
  const bounded = {duration_s: 4, pulse_hz: 50, end_ratio: 2.5, depth: 1, noise: 1};
  const samples = previewSamples(loud, clipped, 8000);
  check(samples, 32000);
  assert.deepEqual(samples, previewSamples({...loud, modes: loud.modes.slice(0, 32)}, bounded, 8000));
  check(previewSamples(response, {duration_s: -1, end_ratio: NaN}, rate), 4800);
  for (const invalid of [0, -1, NaN, Infinity, '48000', 384000]) {
    assert.throws(() => previewSamples(response, {}, invalid), /sample rate/);
  }
});

test('an authored gesture responds to excitation without changing graph-only playback', () => {
  const steady = previewSamples(response, {}, rate);
  const voice = {family:'voices',tags:['vowel'],duration_s:0.8};
  const pressed = previewSamples(response, voice, rate, true);
  const rain = previewSamples(response, {family:'nature',tags:['rain']}, rate, true);
  const pluck = previewSamples(response, {family:'instruments',tags:['pluck']}, rate, true);
  for (const signal of [pressed,rain,pluck]) {
    check(signal,steady.length);
    assert.notDeepEqual(signal,steady);
  }
  assert.deepEqual(steady,previewSamples(response,voice,rate));
  assert.deepEqual(pressed,previewSamples(response,voice,rate,true));
  const late = x => x.slice(9600,14400).reduce((a,n) => a+n*n,0);
  assert(late(pressed)>late(steady)*100);
  assert(late(rain)>late(steady));
  assert.deepEqual(pluck.slice(320),steady.slice(320));
});
