// SPDX-License-Identifier: AGPL-3.0-only
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readPCM, splitBands, combineBands, resample, renderTake, level} = require('./web/spectral.js');
const rate = 44100;
const sine = (hz, n = rate) => Float32Array.from({length:n}, (_,i) => Math.sin(i*hz*2*Math.PI/rate));
const power = signal => signal.reduce((p,x) => p+x*x,0)/signal.length;
const modes = [{hz:440, t60_s:1.2}];

function check(output) {
  for (const channel of output) {
    assert.equal(channel[0], 0);
    assert.equal(channel.at(-1), 0);
    assert(channel.every(x => Number.isFinite(x) && Math.abs(x) <= 0.125));
    assert(channel.some(x => Math.abs(x) > 0.001));
  }
}

test('native PCM including signed minima, 24-bit low bits and stereo order', () => {
  for (const bytes of [2,3]) {
    const max = 2 ** (8*bytes-1);
    const raw = Buffer.alloc(44+4*bytes);
    raw.write('RIFF'); raw.write('WAVEfmt ',8); raw.writeUInt32LE(16,16);
    raw.writeUInt16LE(1,20); raw.writeUInt16LE(2,22); raw.writeUInt32LE(rate,24);
    raw.writeUInt16LE(2*bytes,32); raw.writeUInt16LE(bytes*8,34);
    raw.write('data',36); raw.writeUInt32LE(4*bytes,40);
    [-max,max-1,-1,1].forEach((x,i) => raw.writeIntLE(x,44+bytes*i,bytes));
    const item = {bytes:raw.length, rate_hz:rate, channels:2, bits:bytes*8, start_frame:20, end_frame:22};
    const pcm = readPCM(raw.buffer,item);
    assert.deepEqual(pcm,[Float32Array.of(-1,-1/max),Float32Array.of(1-1/max,1/max)]);
    for (const change of [{channels:1}, {bits:32}, {end_frame:21}, {rate_hz:48000}]) {
      assert.throws(() => readPCM(raw.buffer,{...item,...change}),/format/);
    }
    raw[20] = 3;
    assert.throws(() => readPCM(raw.buffer,item),/format/);
    assert.throws(() => readPCM(raw.buffer.slice(0,-2),item),/format/);
  }
});

test('overlap-add includes every edge and separates off-mode power', () => {
  for (const frames of [80, 1024, 4096, 13649]) {
    const dry = sine(440,frames);
    dry[0] = -1; dry[frames-1] = 1;
    const bands = splitBands(dry,modes,rate);
    assert(combineBands(bands,1).every((s,i) => Math.abs(dry[i]-s) < 1e-7));
  }
  const pass = splitBands(sine(440),modes,rate), reject = splitBands(sine(3520),modes,rate);
  assert(power(pass.resonances) > 0.36);
  assert(power(reject.resonances) < 1e-5);
  assert(power(reject.texture) > 0.49);
});

test('resampler preserves in-band pitch and suppresses aliasing on acceleration', () => {
  for (const step of [0.25,44100/48000,1,1.12481,1.25,2,4]) {
    const count = Math.round(rate/step);
    const out = resample(sine(1000),step,count);
    const error = out.slice(512,-512).map((v,i) => v-Math.sin(2*Math.PI*1000*(i+512)*step/rate));
    assert(power(error) < 1e-10, 'pitch error at step '+step);
    if (step >= 1.25) {
      const rejected = resample(sine(19000),step,count);
      assert(power(rejected.slice(512,-512)) < 1e-10, 'aliased high band at step '+step);
    }
  }
  const upper = resample(sine(20000),44100/48000,48000);
  assert(Math.abs(10*Math.log10(2*power(upper.slice(480,-480)))) < 0.001);
});

test('direct comparison ignores tuning, preserves stereo phase and shares headroom', () => {
  const channels = [sine(440),sine(440).map(x => -x * 0.25)];
  const take = {channels, modes, rate, gain:level(channels)};
  const original = renderTake(take,48000,2,0,true);
  assert.equal(take.bands,undefined);
  assert.equal(original[0].length,48000);
  const full = renderTake(take,48000,1,1,false);
  const up = renderTake(take,48000,2,1,false);
  assert.equal(up[0].length,24000);
  for (const output of [original,full,up]) {
    check(output);
    assert(output[0].every((x,i) => Math.abs(x + 4*output[1][i]) < 1e-7));
  }
  assert(full[0].every((x,i) => Math.abs(x-original[0][i]) < 1e-7));
  for (const ratio of [Infinity,NaN,0.249,4.01]) {
    assert.throws(() => renderTake(take,rate,ratio,1,false),RangeError);
  }
  for (const bad of [0,NaN,Infinity]) {
    assert.throws(() => level([Float32Array.of(bad)]),/No signal/);
  }
});

test('slower probes keep late transients audible within the four-second bound', () => {
  const clip = new Float32Array(rate * 4);
  clip.set(sine(2000,rate/2),rate*3);
  const take = {channels:[clip], modes, rate, gain:level([clip])};
  const out = renderTake(take,rate,0.25,1,false);
  assert.equal(out[0].length,4*rate);
  check(out);
});

test('time inspection distinguishes an evolving spectrum without stereo cancellation', () => {
  const {inspectSignal} = require('./web/spectral.js');
  const signal = sine(440);
  signal.set(sine(2640,rate/2),rate/2);
  const report = inspectSignal([signal,signal.map(x=>-x)],rate);
  for (const [i,hz] of [[25,440],[75,2640]]) {
    assert(Math.abs(report.frames[i].hz - hz) <= report.resolution / 2);
    assert(Math.abs(report.frames[i].db + 3.01) < 0.1);
  }
  assert(report.pixels.some(v => v === 255));
  const empty = inspectSignal([new Float32Array(5000)],rate);
  assert(empty.frames.every(f => f.db === null && f.hz === 0));
  assert(empty.pixels.every(v => v === 0));
});
