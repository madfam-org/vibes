// SPDX-License-Identifier: AGPL-3.0-only
// Reproduce a fitted graph with the two public renderers, without any media pack.
'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {readFileSync, statSync} = require('node:fs');
const {join} = require('node:path');
const {compile, prepare, render} = require('./web/native.js');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Keep the same contour and channel balance. Subtract before any monitoring
// gain, fades or resampling. In-phase and cancelling layers are both possible.
function layers(program, {full, combine}) {
  const {motion, steady, detail, attacks, texture} = compile(program);
  const stride = 3+3*motion.channels;
  const tones = part => part.rows.reduce((sum,row) => sum + row.length/stride,0);
  const onlySteady = combine(0,0,0);
  const noDetail = combine(0,1,1);
  const noAttacks = combine(1,1,0);
  const noTexture = combine(1,0,1);
  let total = 0, a = 0, b = 0, c = 0, d = 0, residual = 0;
  for (const [ch,samples] of full.entries()) {
    for (let i = 0; i < samples.length; i++) {
      const sum = samples[i];
      const tone = onlySteady[ch][i];
      const fast = sum-noDetail[ch][i];
      const burst = sum-noAttacks[ch][i];
      const noise = sum-noTexture[ch][i];
      total += sum*sum;
      a += tone*tone;
      b += fast*fast;
      c += burst*burst;
      d += noise*noise;
      residual += (sum-(tone+fast+burst+noise))**2;
    }
  }
  assert(Number.isFinite(total) && total > 0);
  const relative = power => Math.sqrt(power/total);
  return {
    steady_tones:tones(steady),detail_tones:tones(detail),attack_tones:tones(attacks),
    noise_frames:texture.rows.length,contour_levels:motion.levels.length/2,
    steady_rms_ratio:relative(a),detail_rms_ratio:relative(b),
    attacks_rms_ratio:relative(c),noise_rms_ratio:relative(d),
    recombination_rms_error:relative(residual)
  };
}

function compare(graph) {
  const {meta, ...program} = graph;
  if (!program.nodes?.some(n => n.type === 'resynthesize')) {
    throw Error('Choose a fitted graph with a resynthesize node.');
  }
  const prepared = prepare(program);
  const channels = render(prepared,44100);
  const frames = channels[0].length;
  const result = spawnSync(process.env.PYTHON || 'python3', ['-c', [
    'import json, sys',
    'from hyperobjects_sound.synthesis import audition',
    'sys.stdout.buffer.write(audition(json.load(sys.stdin)))'
  ].join('\n')], {input:JSON.stringify(program), maxBuffer:2*1024*1024});
  if (result.error) throw result.error;
  assert.equal(result.status,0,result.stderr.toString());
  const wav = result.stdout;
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  assert.equal(wav.toString('ascii',8,16),'WAVEfmt ');
  assert.equal(wav.readUInt16LE(20),1);
  assert.equal(wav.readUInt16LE(22),channels.length);
  assert.equal(wav.readUInt32LE(24),44100);
  assert.equal(wav.readUInt16LE(34),24);
  assert.equal(wav.toString('ascii',36,40),'data');
  assert.equal(wav.readUInt32LE(40),frames*channels.length*3);
  const pcm = Buffer.alloc(frames*channels.length*3);
  let at = 0, delta = 0;
  for (let i = 0; i < frames; i++) {
    for (const channel of channels) {
      const sample = channel[i]*8388607;
      delta = Math.max(delta,Math.abs(wav.readIntLE(44+at,3)-sample));
      at = pcm.writeIntLE(Math.round(sample),at,3);
    }
  }
  assert(delta < 1,'Difference in 24-bit sample steps '+delta);
  return {frames,channels:channels.length,max_step:delta,layers:layers(program,prepared),
    pcm24_sha256:sha(pcm),audition_sha256:sha(wav)};
}

function check(file, expected) {
  const info = statSync(file);
  if (!info.isFile() || info.size > 2*1024*1024) throw Error('Expected a graph up to 2 MiB.');
  const bytes = readFileSync(file);
  const digest = sha(bytes);
  if (expected !== undefined) assert.equal(digest,expected);
  return {graph_sha256:digest,...compare(JSON.parse(bytes))};
}

function* inputs(args) {
  if (args.length && !args.includes('--all')) {
    for (const file of args) yield {file};
    return;
  }
  if (args.length !== 1) throw Error('Usage: node audit_render.cjs graph.json ... | --all');
  const root = join(__dirname,'projects');
  const rows = readFileSync(join(root,'docs','sources.jsonl'),'utf8').trim().split('\n');
  const seen = new Set();
  for (const line of rows) {
    const {slug,graph_sha256} = JSON.parse(line);
    assert(/^[a-z0-9-]+$/.test(slug) && !seen.has(slug) && /^[a-f0-9]{64}$/.test(graph_sha256));
    seen.add(slug);
    yield {slug,file:join(root,slug,'sound.graph.json'),expected:graph_sha256};
  }
}

if (require.main === module) {
  let graphs = 0, samples = 0, maximum = 0;
  for (const {file,slug,expected} of inputs(process.argv.slice(2))) {
    try {
      const row = check(file,expected);
      console.log(JSON.stringify({...(slug ? {slug} : {file}),...row}));
      graphs++;
      samples += row.frames*row.channels;
      maximum = Math.max(maximum,row.max_step);
    } catch (error) {
      throw new Error((slug || file)+' failed', {cause:error});
    }
  }
  console.error(graphs,graphs === 1 ? 'graph ·' : 'graphs ·',samples,
    'samples · maximum difference',maximum,'24-bit steps');
}

module.exports = {compare, check, inputs};
