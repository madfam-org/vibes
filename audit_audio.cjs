// SPDX-License-Identifier: AGPL-3.0-only
// Full offline signal audit. Feed one JSON array of [slug, response, study] triples.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createHash} = require('node:crypto');
const {performance} = require('node:perf_hooks');
const preview = require('./web/preview.js');
const {readPCM, renderTake, combineBands} = require('./web/spectral.js');
const root = process.argv[2];
const index = JSON.parse(readFileSync(join(root, 'index.json')));
const rows = JSON.parse(readFileSync(0, 'utf8'));
const times = [];
let frames = 0, samples = 0, errors = 0, worst = 0, stereo = 0, different = 0, peak = 0;
const seen = new Set();
let handAuthored = 0, centered = 0, possibleClipping = 0;
for (const [slug, response, study] of rows) {
  const item = index[slug];
  if (!item) {
    for (const hz of [44100, 48000]) {
      const plain = preview.previewSamples(response, study, hz);
      const driven = preview.previewSamples(response, study, hz, true);
      assert.deepEqual(driven, preview.previewSamples(response, study, hz, true));
      assert.notDeepEqual(plain, driven, slug);
      assert.equal(driven.length, plain.length);
      assert.equal(driven[0], 0);
      assert.equal(driven.at(-1), 0);
      assert(driven.some(x => x !== 0));
      assert(driven.every(x => Number.isFinite(x) && Math.abs(x) <= 0.125));
    }
    handAuthored++;
    continue;
  }
  assert.equal(seen.has(slug), false);
  seen.add(slug);
  const raw = readFileSync(join(root, item.sha256 + '.wav'));
  assert.equal(createHash('sha256').update(raw).digest('hex'), item.sha256);
  const channels = readPCM(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), item);
  const take = {channels, rate:item.rate_hz, bits:item.bits, modes:response.modes};
  assert.equal(study.hz, response.fundamental_hz);
  frames += channels[0].length;
  if (channels.length === 2) stereo++;
  const start = performance.now();
  const full = renderTake(take, take.rate, 1, 1, false);
  times.push(performance.now() - start);
  const original = renderTake(take, take.rate, 1, 1, true);
  const focused = renderTake(take, take.rate, 1, 0, false);
  if (take.quality.offsets.some(x => x !== 0)) centered++;
  if (take.quality.longestRun >= 3) possibleClipping++;
  assert.equal(full.length, item.channels);
  let delta = 0;
  for (const [c, signal] of channels.entries()) {
    const decoded = combineBands(take.bands[c], 1);
    assert.equal(decoded.length, signal.length);
    assert.equal(full[c].length, signal.length);
    assert.equal(full[c][0], 0);
    assert.equal(full[c].at(-1), 0);
    samples += signal.length;
    for (let i = 0; i < signal.length; i++) {
      const error = Math.abs(signal[i] - decoded[i]);
      if (error * 2 ** (item.bits - 1) >= 0.5) errors++;
      worst = Math.max(worst, error);
      delta += Math.abs(full[c][i] - focused[c][i]);
      peak = Math.max(peak, Math.abs(full[c][i]), Math.abs(focused[c][i]));
      if (Math.abs(full[c][i] - original[c][i]) > 1e-7) assert.fail(slug + ' comparison mismatch');
    }
  }
  if (delta > 1e-5) different++;
  if (seen.size % 100 === 0) console.error(seen.size + ' verified');
}
times.sort((a,b) => a-b);
console.log(JSON.stringify({
  handAuthored, recordingBased:seen.size, stereo, frames, samples, sampleErrors:errors, maxAbsoluteError:worst,
  distinctFocusedModels:different, centered, possibleClipping, peak, medianMs:times[Math.floor(times.length / 2)],
  p95Ms:times[Math.floor(times.length * 0.95)]
}, null, 2));
assert.equal(seen.size, Object.keys(index).length);
assert.equal(different, seen.size);
assert.equal(errors, 0);
assert.ok(peak > 0 && peak <= 0.125 && Number.isFinite(worst));
