// SPDX-License-Identifier: AGPL-3.0-only
// The same procedures run in the dedicated browser worker.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {spawnSync} = require('node:child_process');
const vm = require('node:vm');
const {Blob} = require('node:buffer');
const {compile, prepare, render, authored} = require('./web/native.js');
const {previewSamples} = require('./web/preview.js');

function graph(slug = 'fsd-bark-100032') {
  const value = JSON.parse(readFileSync(join(__dirname, 'projects', slug, 'sound.graph.json')));
  delete value.meta; // In particular there is no source URL or analysis metadata.
  return value;
}
const stereo = 'vsco-piccolo-sustain-g6-9509e21';
const part = (g,id) => g.nodes.find(n => n.id === id).params;

test('all authored programs agree with the shared reader, including pluck nodes', () => {
  const result = spawnSync(process.env.PYTHON || 'python3', ['-c', [
    'from pathlib import Path',
    'import json',
    'from hyperobjects_sound import read_complex, response',
    'for file in Path("projects").glob("*/project.json"):',
    '    if file.parent.name.startswith(("fsd-", "vsco-")): continue',
    '    row = read_complex(file)',
    '    hz = row["graph"]["meta"].get("study", {}).get("hz", 220)',
    '    string = row["excitation"]["role"] == "string"',
    '    for length in ([650,224] if string else [None]):',
    '        print(json.dumps([row["slug"], response(row,hz,length)]))'
  ].join('\n')], {cwd:__dirname});
  assert.equal(result.status,0,result.stderr.toString());
  const samples = result.stdout.toString().trim().split('\n').map(JSON.parse);
  assert.equal(new Set(samples.map(([id])=>id)).size,32);
  for (const [id,reference] of samples) {
    const g = JSON.parse(readFileSync(join(__dirname,'projects',id,'sound.graph.json')));
    g.nodes.reverse();
    const {response,study} = authored(g,{length_mm:reference.length_mm});
    assert.equal(response.fundamental_hz,reference.fundamental_hz);
    assert.equal(response.attack_ms,reference.attack_ms);
    assert.equal(response.modes.length,reference.modes.length);
    for (const [i,m] of response.modes.entries()) {
      const ref = reference.modes[i];
      assert.equal(m.hz,ref.hz);
      assert.equal(m.t60_s,ref.t60_s);
      assert(Math.abs(m.gain-ref.gain)<2e-12);
    }
    if (id === 'finger-pluck' && reference.length_mm === 224) {
      assert.deepEqual(response.modes.map(m=>m.hz),[220,660,1100,1540,1980]);
    }
    const a = previewSamples(response,study,44100,true);
    const b = previewSamples(reference,study,44100,true);
    assert.equal(a.length,b.length);
    for (let i=0; i<a.length; i++) if (Math.abs(a[i]-b[i])>1e-7) assert.fail(id);
  }
  assert.throws(()=>authored(graph('finger-pluck'),{length_mm:100}));
  assert.throws(()=>authored(graph()));
});

test('an edited graph reproduces the preview and exported WAV retains its credits', async () => {
  for (const slug of ['fsd-bark-100032',stereo]) {
    const g = JSON.parse(readFileSync(join(__dirname, 'projects', slug, 'sound.graph.json')));
    const {name, version} = JSON.parse(readFileSync(join(__dirname, 'projects', slug, 'project.json')));
    const source = {slug, name, version, graph:g};
    const ui = {detailLevel:{valueAsNumber:55}, attackLevel:{valueAsNumber:0},
      noiseLevel:{valueAsNumber:9}, listen:{disabled:false}};
    const scope = vm.createContext({ui, source, structuredClone, TextEncoder, Blob, studyOf:()=>g.meta.study});
    vm.runInContext(readFileSync(join(__dirname,'web/listen.js'),'utf8'),scope);
    const drive = {fundamental_hz:g.meta.study.hz};
    const job = scope.graphJob(source,44100,drive,true);
    assert(!('meta' in job.graph));
    const preview = render(prepare(job.graph),44100,job.ratio,job.noise,job.detail,job.attacks);
    const saved = scope.graphForSaving();
    assert.equal(part(saved,'attacks').gain_db,-96);
    assert.equal(part(g,'attacks').gain_db,0);
    assert.deepEqual(saved.meta.provenance,g.meta.provenance);
    assert.deepEqual(render(prepare(saved),44100),preview);
    const template = '<script type="application/json" id="documents">[]</script>';
    const unusual = {...saved, meta:{...saved.meta, label:'$&</script><b>Label</b>'}};
    const player = await scope.playerBlob(template, source, unusual, {speed:.5}).text();
    assert.equal(player.split('</script>').length,2);
    const [entry] = JSON.parse(player.match(/>(.*)<\/script>/)[1]);
    // The edit metadata came from the page VM. Compare the serialized data
    // without requiring the two realms to share Object.prototype.
    assert.deepEqual(entry, structuredClone({name:name.en,slug,graph:unusual,speed:.5}));
    const credits = scope.graphCredits(source,scope.previewSettings(source, drive));
    const file = scope.wavBlob(preview,credits);
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.readUInt32LE(4),bytes.length-8);
    assert.equal(bytes.readUInt32LE(40),preview[0].length*3*preview.length);
    const info = bytes.subarray(bytes.length-credits.size);
    assert.equal(info.toString('ascii',0,4),'LIST');
    assert.equal(info.readUInt32LE(4),info.length-8);
    const p = g.meta.provenance;
    for (const key of [p.creator,p.url,p.sha256,p.licence,p.credits || p.dataset.creator,slug]) {
      assert(info.includes(key));
    }
  }
});

test('one graph independently agrees with the Python reference to 24-bit precision', () => {
  for (const slug of ['fsd-bark-100032',stereo]) {
    const g = graph(slug);
    g.nodes.reverse();
    const result = spawnSync(process.env.PYTHON || 'python3', ['-c', [
      'import json, sys',
      'from hyperobjects_sound.synthesis import audition',
      'sys.stdout.buffer.write(audition(json.load(sys.stdin)))'
    ].join('\n')], {input:JSON.stringify(g), maxBuffer:2*1024*1024});
    assert.equal(result.status, 0, result.stderr.toString());
    const wav = result.stdout;
    const channels = render(prepare(g),44100);
    assert.equal(wav.readUInt16LE(22), channels.length);
    assert.equal(wav.readUInt16LE(34), 24);
    assert.equal(wav.readUInt32LE(24),44100);
    assert.equal(wav.readUInt32LE(40),channels.length*channels[0].length*3);
    let at = 44, delta = 0;
    for (let i = 0; i < channels[0].length; i++) {
      for (const channel of channels) {
        delta = Math.max(delta, Math.abs(wav.readIntLE(at,3)-channel[i]*8388607));
        at += 3;
      }
    }
    assert(delta < 1, slug+' difference in sample steps '+delta);
  }
});

test('native branch uses neither fetch nor the source comparison cache', async () => {
  const replies = [];
  let requests = 0;
  const context = vm.createContext({
    self:{postMessage:reply=>replies.push(reply)},
    fetch:()=>{ requests++; throw Error('network disabled'); },
    importScripts:(...names)=>names.forEach(name=>load(name.slice(1)))
  });
  function load(name) {
    vm.runInContext(readFileSync(join(__dirname,'web',name), 'utf8'),context,{filename:name});
  }
  load('listen-worker.js');
  const g = graph();
  const post = async data => {
    await context.self.onmessage({data:{rate:48000, ratio:1, graph:g, ...data}});
    const reply = replies.at(-1);
    assert.equal(reply.error,undefined);
    return reply.channels[0];
  };
  const full = await post({});
  assert.equal(full.length,Math.round(14004*48000/44100));
  for (const key of ['detail','noise','attacks']) {
    assert.notDeepEqual(await post({[key]:0}),full);
    assert.deepEqual(await post({}),full);
  }
  part(g,'texture').seed++;
  assert.notDeepEqual(await post({}),full);
  assert.equal(requests,0);
});

test('duration, level and stereo identity survive retuning and device conversion', () => {
  const g = graph(stereo), program = prepare(g);
  for (const rate of [8000,44100,48000,96000]) {
    for (const speed of [.25,1,1.5,4]) {
      const channels = render(program,rate,speed);
      assert.equal(channels.length,2);
      assert.notDeepEqual(channels[0],channels[1]);
      const frames = Math.min(4*rate, Math.round(part(g,'motion').samples*rate/(44100*speed)));
      let energy = 0;
      for (const channel of channels) {
        assert.equal(channel.length,frames);
        assert.equal(channel[0],0);
        assert.equal(channel.at(-1),0);
        for (const v of channel) {
          if (!Number.isFinite(v) || Math.abs(v) > .125) assert.fail('invalid sample');
          energy += v*v;
        }
      }
      assert(energy > 0 && Math.sqrt(energy/(2*frames)) <= .025001);
    }
  }
  for (const ratio of [0,4.01,NaN,Infinity]) {
    assert.throws(()=>render(program,48000,ratio), RangeError);
  }
});

test('bad edges, invalid counts, out-of-band and ambiguous controls fail closed', () => {
  for (const change of [
    g=>g.nodes.push(g.nodes[0]),
    g=>g.nodes.at(-1).inputs.attacks='motion',
    g=>part(g,'detail').rows.pop(),
    g=>part(g,'steady').rows[0]='000000',
    g=>part(g,'steady').rows[0]='!!!!!!',
    g=>part(g,'motion').samples=176401,
    g=>part(g,'motion').channels=8,
    g=>part(g,'attacks').events.push(part(g,'attacks').events.at(-1)),
    g=>part(g,'texture').seed=0,
    g=>part(g,'texture').rows[0]='too short',
    g=>part(g,'steady').gain_db=Infinity,
    g=>part(g,'voice').reference_hz=-1
  ]) {
    const g = graph();
    change(g);
    assert.throws(()=>prepare(g),/Invalid native/);
  }
  assert.throws(()=>compile(graph('bronze-bowl')), /Invalid native/);
});
