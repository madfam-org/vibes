// SPDX-License-Identifier: AGPL-3.0-only
// The same procedures run in the dedicated browser worker.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {spawnSync} = require('node:child_process');
const vm = require('node:vm');
const {Blob} = require('node:buffer');
const {compile, prepare, render, authored, readLayer} = require('./web/native.js');
const {previewSamples} = require('./web/preview.js');

function graph(slug = 'fsd-bark-100032') {
  const value = JSON.parse(readFileSync(join(__dirname, 'projects', slug, 'sound.graph.json')));
  delete value.meta; // In particular there is no source URL or analysis metadata.
  return value;
}
const stereo = 'vsco-piccolo-sustain-g6-9509e21';
const part = (g,id) => g.nodes.find(n => n.id === id).params;

test('inspect the actual control fields, times and sparse event indices without a recording', () => {
  const g = graph(stereo);
  const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
  const encode = n => digits[n>>12]+digits[(n>>6)&63]+digits[n&63];
  const row = encode(4402)+encode(13*512+128)+encode(511*512+256);
  part(g,'steady').rows[1] = row;
  part(g,'attacks').events = [encode(1)+row,encode(20)+row];
  part(g,'texture').rows[0] = '3'.repeat(48)+'_'.repeat(48)+digits[62].repeat(48);
  const end = g.nodes.find(n => n.id === g.outputs.voice);
  g.nodes.find(n => n.id === 'steady').id = end.inputs.steady = 'renamed';
  g.nodes.reverse();
  const snapshot = structuredClone(g);
  const tones = readLayer(g,'renamed');
  assert.equal(tones.center(1),0);
  assert.equal(tones.nearest(0),1);
  assert.equal(tones.key,'steady');
  assert.deepEqual(tones.at(1),[{hz:440.2,controls:[{db:-3.25,degrees:90},{db:null,degrees:180}]}]);
  const clicks = readLayer(g,'attacks');
  assert.equal(clicks.count,2);
  assert.equal(clicks.center(1),19*32/44100);
  assert.deepEqual(clicks.at(1),tones.at(1));
  assert.throws(() => clicks.at(2), /Invalid/);
  const noise = readLayer(g,'texture').at(0);
  assert.equal(noise.length,48);
  assert.deepEqual(noise[0],{low:44100/1024,high:2*44100/1024,db:[-4.5,null],coherence:1});
  assert.equal(noise.at(-1).high,22050);
  const dynamics = readLayer(g,'motion');
  assert.equal(dynamics.at(dynamics.count-1)[0].end,part(g,'motion').samples);
  assert.equal(readLayer(g,'output'),null);
  assert.deepEqual(g,snapshot);
  const mono = graph();
  part(mono,'attacks').events = [];
  assert.equal(readLayer(mono,'attacks').count,0);
  assert.equal(readLayer(mono,'texture').at(2)[0].coherence,null);
});

test('all 32 compact studies agree with the shared reader, including pluck nodes', () => {
  const result = spawnSync(process.env.PYTHON || 'python3', ['-c', [
    'from pathlib import Path',
    'import json',
    'from hyperobjects_sound import read_complex, response',
    'physical = set()',
    'for file in Path("projects").glob("*/project.json"):',
    '    if file.parent.name.startswith(("fsd-", "vsco-")): continue',
    // The instrument worker has a separate reader. A perform output is not an envelope.
    '    g = json.loads(file.with_name("sound.graph.json").read_bytes())',
    '    output = next(n for n in g["nodes"] if n["id"] == g["outputs"]["voice"])',
    '    if output["type"] == "perform":',
    '        physical.add(file.parent.name)',
    '        continue',
    '    row = read_complex(file)',
    '    hz = row["graph"]["meta"].get("study", {}).get("hz", 220)',
    '    string = row["excitation"]["role"] == "string"',
    '    for length in ([650,224] if string else [None]):',
    '        print(json.dumps([row["slug"], response(row,hz,length)]))',
    'assert len(physical) == 62, len(physical)'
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

test('empty events and the stored gain floor disable only those layer edits', () => {
  const scope = vm.createContext({structuredClone});
  vm.runInContext(readFileSync(join(__dirname,'web','graph-files.js'),'utf8'),scope);
  const ui = {};
  for (const layer of ['detail','attack','noise']) {
    ui[layer+'Level'] = {setAttribute(name,value){ this[name]=value; },
      get valueAsNumber(){ return Number(this.value); }};
    ui[layer+'Amount'] = {};
  }
  const empty = graph();
  part(empty,'attacks').events = [];
  part(empty,'texture').gain_db = -96;
  scope.resetLayerControls(ui,empty);
  assert(ui.attackLevel.disabled && ui.noiseLevel.disabled && !ui.detailLevel.disabled);
  assert.equal(ui.attackLevel['aria-valuetext'],'No events');
  assert.equal(ui.attackAmount.value,'No events');
  assert.equal(ui.noiseAmount.value,'At −96 dB');
  ui.attackLevel.value = 0;
  assert.deepEqual(scope.trimmedGraph({graph:empty},ui),empty);
  scope.resetLayerControls(ui,graph());
  assert(!ui.attackLevel.disabled && !ui.noiseLevel.disabled);
  assert.equal(ui.attackAmount.value,'100%');
  assert.equal(ui.attackLevel['aria-valuetext'],'100%');
});

test('an edited graph reproduces the preview and exported WAV retains its credits', async () => {
  for (const slug of ['fsd-bark-100032',stereo]) {
    const g = JSON.parse(readFileSync(join(__dirname, 'projects', slug, 'sound.graph.json')));
    const {name, version} = JSON.parse(readFileSync(join(__dirname, 'projects', slug, 'project.json')));
    const source = {slug, name, version, graph:g};
    const ui = {detailLevel:{valueAsNumber:55}, attackLevel:{valueAsNumber:0},
      noiseLevel:{valueAsNumber:9}, listen:{disabled:false}};
    const scope = vm.createContext({ui, source, structuredClone, TextEncoder, Blob, studyOf:()=>g.meta.study});
    for (const path of ['graph-files.js','listen.js']) {
      vm.runInContext(readFileSync(join(__dirname,'web',path),'utf8'),scope);
    }
    const drive = {fundamental_hz:g.meta.study.hz};
    const job = scope.graphJob(source,44100,drive,true);
    assert(!('meta' in job.graph));
    const preview = render(prepare(job.graph),44100,job.ratio,job.noise,job.detail,job.attacks);
    const saved = scope.graphForSaving();
    assert.equal(part(saved,'attacks').gain_db,-96);
    assert.equal(part(g,'attacks').gain_db,0);
    assert.deepEqual(saved.meta.provenance,g.meta.provenance);
    assert.deepEqual(render(prepare(saved),44100),preview);
    const revised = scope.trimmedGraph({...source,graph:saved},ui);
    assert.equal(part(revised,'attacks').gain_db,-96);
    assert.equal(scope.layerTrim(saved,ui,'attacks').scale,1);
    const stripped = structuredClone(saved);
    delete stripped.meta;
    assert.equal(scope.trimmedGraph({slug,graph:stripped},ui).meta.edits.from,slug);
    const template = '<script type="application/json" id="documents">[]</script>';
    const unusual = {...saved, meta:{...saved.meta, label:'$&</script><b>Label</b>'}};
    const player = await scope.playerBlob(template, source, unusual, {speed:.5}).text();
    assert.equal(player.split('</script>').length,2);
    const [entry] = JSON.parse(player.match(/>(.*)<\/script>/)[1]);
    // The edit metadata came from the page VM. Compare the serialized data
    // without requiring the two realms to share Object.prototype.
    assert.deepEqual(entry, structuredClone({name:name.en,slug,version,graph:unusual,speed:.5}));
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

test('compare fitted graphs at 24-bit precision with no metadata or comparison pack', () => {
  const audit = require('./audit_render.cjs');
  const all = [...audit.inputs(['--all'])];
  assert.equal(all.length,1127);
  const {file} = all[0];
  assert.throws(() => audit.check(file,'0'.repeat(64)),/strictly equal/);
  assert.throws(() => audit.compare(graph('bronze-bowl')),/fitted graph/);
  assert.throws(() => [...audit.inputs([])],/Usage/);
  assert.deepEqual([...audit.inputs(['saved.json'])],[{file:'saved.json'}]);
  for (const [slug, count] of [['fsd-bark-100032',1],[stereo,2]]) {
    const g = graph(slug);
    g.nodes.reverse();
    // Arbitrary metadata cannot be serialized into the Python program.
    g.meta = {toJSON(){ throw Error('metadata reached a renderer'); }};
    const result = audit.compare(g);
    assert.equal(result.channels,count);
    assert.equal(result.frames,part(g,'motion').samples);
    const layers = result.layers;
    for (const key of ['steady','detail','noise']) {
      assert(layers[key+'_rms_ratio'] > 0);
    }
    assert(layers.steady_tones > 0 && layers.detail_tones > 0);
    const hasBursts = part(g,'attacks').events.length > 0;
    assert.equal(layers.attack_tones > 0,hasBursts);
    assert.equal(layers.attacks_rms_ratio > 0,hasBursts);
    assert.equal(layers.contour_levels,Math.ceil(result.frames/32));
    assert.equal(layers.noise_frames,Math.ceil(result.frames/256)+3);
    assert(layers.recombination_rms_error < 1e-6);
    assert.match(result.pcm24_sha256,/^[a-f0-9]{64}$/);
    assert.match(result.audition_sha256,/^[a-f0-9]{64}$/);
    assert(result.max_step < 1);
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
