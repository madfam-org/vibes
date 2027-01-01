// SPDX-License-Identifier: AGPL-3.0-only
// The test builds a real graph. Only the DOM and worker message boundary are stand-ins.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {pathToFileURL} = require('node:url');
const vm = require('node:vm');

const root = pathToFileURL(join(__dirname,'projects/docs/instruments/player/')).href;
const programAndWiring = JSON.parse(execFileSync(process.env.PYTHON || 'python', ['-c', `
import json
from pathlib import Path
from hyperobjects_sound import read_complex
from hyperobjects_sound.graph import compile_program
from instruments import wiring
from portable import bundle, comparison_worker
g = read_complex(Path("projects/classical-guitar/project.json"))["graph"]
p = compile_program(g)
print(json.dumps([p, wiring(g, p["instrument"]), bundle(), comparison_worker()]))
`],{cwd:__dirname, maxBuffer:8*1024*1024}));
const [program,wiring,playerCode,takeCode] = programAndWiring;
const port = 62;
const settings = {rate:48000, seconds:0.25, velocity:0.68, calibration:1};

test('bounded drive parameters require one exact value and controls depend on the selected model', () => {
  const scope = {};
  vm.runInNewContext(readFileSync(join(__dirname,'web/physical.js'),'utf8'),scope);
  for (const [key,min,max] of [['effort',1,100],['fit',0,100],['contact',2,98],['hardness',0,100]]) {
    const from = input => scope.drivePercent(new URLSearchParams(input),key,min,max);
    for (const v of [min,41,max]) assert.equal(from({[key]:String(v)}),v);
    for (const v of [min-1,max+1,' 2','1.5','+3','0x05','1e1','05','']) assert.equal(from({[key]:String(v)}),null);
    assert.equal(from(key+'=40&'+key+'=30'),null);
  }
  const net = program.instrument;
  assert.equal(scope.hasContact(net,62),true);
  assert.equal(scope.hasContact(net,-1),false);
  assert.equal(scope.hasContact({...net,ports:[{...net.ports[0],controls:{shake:1}}]},0),false);
  const options = n => Array.from(scope.techniques(n),([k])=>k);
  assert.deepEqual(options(net),['main','tasto','nail','mute']);
  assert.deepEqual(options({...net,actuator:{kind:'bow',sustain:true},family:'bowed'}),['main','pizzicato','short']);
  const brass = {...net,actuator:{kind:'air',sustain:true},family:'brass'};
  assert.deepEqual(options(brass),['main','short']);
  assert.deepEqual(options({...brass,response:{gestures:[{name:'mute'}]}}),['main','short','mute']);
  assert.equal(scope.fixedContact('nail'),88);
  assert.equal(scope.fixedContact('tasto'),52);
  assert.equal(scope.fixedContact('main'),null);
});

test('a saved drive distinguishes the requested position, applied point and active fit', async () => {
  const scope = {};
  vm.runInNewContext(readFileSync(join(__dirname,'web/physical.js'),'utf8'),scope);
  const {prepareGesture} = await import(new URL('../playing/gesture.mjs',root));
  const regular = prepareGesture(program,port,{...settings,contact:0.37});
  const meta = scope.appliedDrive(regular);
  assert.equal(meta.applied_contact,0.37);
  assert.equal(meta.fit_tag,'main');
  assert.ok(meta.fit_amount > 0 && meta.fit_amount <= 1);
  assert.equal(meta.balanced,true);
  const nail = prepareGesture(program,port,{...settings,contact:0.37,technique:'nail',calibration:0});
  assert.deepEqual({...scope.appliedDrive(nail)},
    {applied_contact:0.88,fit_tag:null,fit_amount:0,balanced:false});
  const shake = {...nail,net:{...nail.net,ports:[{controls:{shake:true},sources:[0]}]},index:0};
  assert.equal(scope.appliedDrive(shake).applied_contact,null);
});

test('an antenna path needs two distinct positions and a complete duration', () => {
  const scope = {};
  vm.runInNewContext(readFileSync(join(__dirname,'web/physical.js'),'utf8'),scope);
  const read = (query,saved=null) => scope.handSweep(new URLSearchParams(query),0,61,saved);
  const path = {to:60,ms:100};
  assert.deepEqual({...read('port=0&to=60&sweep=100')},path);
  assert.deepEqual({...read('port=0',path)},path);
  assert.deepEqual({...read('port=0&to=33&sweep=2400',path)},{to:33,ms:2400});
  assert.deepEqual({...scope.handSweep(new URLSearchParams('port=33&to=0&sweep=1375'),33,61)},{to:0,ms:1375});
  for (const query of ['to=0&sweep=500','to=61&sweep=100','to=1','sweep=400',
    'to=1&sweep=99','to=1&sweep=2401','to=1&sweep=100.2','to=1&to=2&sweep=1000',
    'to=1&sweep=1000&sweep=1200','to=01&sweep=1000','sweep=0']) {
    assert.equal(read('port=0&'+query,path),null);
  }
  assert.equal(read('to=1&sweep=100'),null);
  assert.equal(read('port=1&to=2&sweep=300'),null);
  assert.equal(read('port=0',{to:2,ms:10}),null);
});

test('restoring the catalogue preserves ambiguous drive fields for validation', () => {
  const scope = {};
  for (const name of ['collection','physical']) {
    vm.runInNewContext(readFileSync(join(__dirname,'web/'+name+'.js'),'utf8'),scope);
  }
  for (const key of ['port','to','sweep','shift']) {
    const params = new URLSearchParams('port=33&to=45&sweep=1000&shift=-12&q=ignored');
    params.append(key,params.get(key));
    const target = new URLSearchParams('q=antenna&to=1&node=previous');
    scope.restoreDrive(params,target);
    assert.equal(target.get('q'),'antenna');
    assert.equal(target.has('node'),false);
    assert.equal(target.getAll(key).length,2);
    if (key==='shift') assert.equal(scope.pitchShift(target),null);
    else assert.equal(scope.handSweep(target,33,61),null);
  }
});

test('theremin pitch shift accepts bounded decimal cents without ambiguous values', () => {
  const scope = {};
  vm.runInNewContext(readFileSync(join(__dirname,'web/physical.js'),'utf8'),scope);
  for (const n of [-1200,-31.766654,0,31.766654,1200]) {
    assert.equal(scope.pitchShift(new URLSearchParams('shift='+n)),n);
  }
  for (const n of ['1200.1','-1201','-1e2','1.0020001','1&shift=2','Infinity','']) {
    assert.equal(scope.pitchShift(new URLSearchParams('shift='+n)),null);
  }
});

function controlledSolver(reuse = true) {
  const scope = {DOMException};
  vm.runInNewContext(readFileSync(join(__dirname,'web/physical.js'),'utf8'),scope);
  const workers = [];
  const solver = scope.physicalSolver(() => {
    const worker = {
      messages:[], terminated:false,
      terminate() { this.terminated = true; },
      postMessage(input) { this.messages.push(input); },
      deliver(data) { this.onmessage({data}); },
    };
    workers.push(worker);
    return worker;
  },reuse);
  const prefixes = [];
  function request(port) {
    const control = new AbortController();
    const result = solver.submit({port},control.signal,x => prefixes.push(x));
    return {control,result};
  }
  return {solver,workers,request,prefixes};
}

test('switching ports during module load keeps a single worker and drops stale audio', async () => {
  const {solver,workers,request,prefixes} = controlledSolver();
  solver.warm();
  const first = request(1), worker = workers[0];
  first.control.abort();
  await assert.rejects(first.result,{name:'AbortError'});
  for (let port = 2; port < 20; port++) {
    const pending = request(port);
    pending.control.abort();
    await assert.rejects(pending.result,{name:'AbortError'});
  }
  const latest = request(20);
  solver.warm();
  assert.equal(workers.length,1);
  assert.equal(worker.terminated,false);
  assert.deepEqual(worker.messages,[{port:1}]);
  worker.deliver({prefix:'expired'});
  worker.deliver({channels:'expired'});
  assert.deepEqual(worker.messages,[{port:1},{port:20}]);
  worker.deliver({prefix:'new'});
  worker.deliver({channels:'new'});
  assert.deepEqual(await latest.result,{channels:'new'});
  assert.deepEqual(prefixes,['new']);
  assert.ok(solver.idle());
  const next = request(31);
  worker.deliver({channels:'another instrument'});
  assert.deepEqual(await next.result,{channels:'another instrument'});
  assert.equal(workers.length,1);
});

test('the newest preview recovers from a failed module or render without reviving cancelled work', async () => {
  const {workers,request} = controlledSolver();
  const old = request(0);
  const first = workers[0];
  const stale = first.onmessage;
  old.control.abort();
  await assert.rejects(old.result,{name:'AbortError'});
  const next = request(2);
  first.onerror({preventDefault() {}});
  assert.ok(first.terminated);
  assert.equal(workers.length,2);
  stale({data:{channels:'wrong'}});
  workers[1].deliver({channels:'right'});
  assert.deepEqual(await next.result,{channels:'right'});
  const failed = request(3);
  workers[1].deliver({error:'Unsupported position'});
  await assert.rejects(failed.result,/Unsupported position/);
  assert.ok(workers[1].terminated);
  const retry = request(4);
  workers[2].deliver({channels:'retry'});
  assert.deepEqual(await retry.result,{channels:'retry'});
});

test('cancelling a download still releases its dedicated worker immediately', async () => {
  const {workers,request} = controlledSolver(false);
  const download = request(4);
  download.control.abort();
  await assert.rejects(download.result,{name:'AbortError'});
  assert.equal(workers.length,1);
  assert.ok(workers[0].terminated);
});

// Include the same script text the browser spins up in its offline worker.
function portableWorker() {
  let result;
  const self = {postMessage:value => {result = value;}};
  const body = vm.runInNewContext(playerCode+'\nsynthesis.toString()');
  vm.runInNewContext('('+body+')().listen()', {self,TextEncoder,structuredClone});
  return (program,port,settings,file=false) => {
    result = null;
    self.onmessage({data:{program,port,settings,file}});
    assert.equal(result.error,undefined);
    return result;
  };
}

test('the portable worker preserves 24-bit stereo when retuned at each export rate', async () => {
  const {prepareGesture:prepare} = await import(new URL('../playing/gesture.mjs',root));
  const {Renderer,wav} = await import(root+'audio.mjs');
  const render = portableWorker();
  for (const rate of [48000,96000,192000]) {
    const config = {...settings,rate,cents:23.145,velocity:0.69,calibration:0.99};
    const reference = new Renderer(prepare(program,port,config));
    const expected = wav(reference.read(reference.remaining),rate);
    assert.deepEqual(Buffer.from(render(program,port,config,true).pcm),Buffer.from(expected));
  }
});

test('the first pressure trace and the finished stereo response share the same samples', async () => {
  const {prepareGesture:prepare} = await import(new URL('../playing/gesture.mjs',root));
  const {Renderer} = await import(root+'audio.mjs');
  const {trace} = await import(root+'motion.mjs');
  const messages = [];
  // Resolve the two absolute same-origin imports against the pinned public player.
  const worker = readFileSync(join(__dirname,'web/physical-worker.mjs'),'utf8')
    .replaceAll('/instruments/player/',root)
    .replaceAll('/instruments/playing/',new URL('../playing/',root).href);
  // Moving the output buffers must leave the worker usable for another position.
  globalThis.self = {postMessage: (msg,transfer=[]) => messages.push(structuredClone(msg,{transfer}))};
  try {
    await import('data:text/javascript;base64,'+Buffer.from(worker).toString('base64'));
    self.onmessage({data:{program,port,settings,early:true}});
    self.onmessage({data:{program,port:0,settings:{...settings,velocity:0.37},early:true}});
    self.onmessage({data:{program,port,settings,early:true}});
  } finally {
    delete globalThis.self;
  }
  assert.equal(messages.length,6);
  assert.deepEqual(messages.slice(4),messages.slice(0,2));
  const other = new Renderer(prepare(program,0,{...settings,velocity:0.37}));
  assert.deepEqual(messages[3].channels,other.read(other.remaining));
  const [{prefix},{channels,peak}] = messages;
  const voice = prepare(program,port,settings);
  const exact = new Renderer(voice);
  const audio = exact.read(exact.remaining);
  assert.ok(peak>0 && peak<1);
  assert.deepEqual(channels,audio);
  assert.deepEqual(prefix,audio[0].slice(0,4802));
  for (const pixels of [310,760]) {
    const span = Math.round(4*settings.rate/voice.f0);
    assert.deepEqual(trace(prefix,2400,span,pixels),trace(audio[0],2400,span,pixels));
  }
});

test('catalogue restores a changed query on popstate and opens each model only once', () => {
  const events = {}, tasks = [], visits = [];
  const location = new URL('https://vibes-lab.madfam.io/?port=7&stroke=reverse#mandolin');
  const scope = {location, window:{addEventListener:(name,fn) => {events[name]=fn;}},
    setTimeout:fn => tasks.push(fn)};
  vm.runInNewContext(readFileSync(join(__dirname,'web/collection.js'),'utf8'),scope);
  scope.followViews(() => visits.push(location.search+location.hash));
  const flush = () => {while (tasks.length) tasks.shift()();};
  // A model choice sets the hash before dropping the old controls.
  location.hash='piano';
  events.popstate();
  location.search='';
  events.hashchange();
  flush();
  // A different query can suppress hashchange during Back or Forward.
  location.href='https://vibes-lab.madfam.io/?port=7&stroke=reverse#mandolin';
  events.popstate();
  flush();
  location.href='https://vibes-lab.madfam.io/?port=22&effort=44#piano';
  events.popstate();
  flush();
  events.hashchange();
  // Jump past an intervening entry to a different note on the same model.
  location.search='?port=15&effort=36';
  events.popstate();
  flush();
  // Moving a slider changes the current URL without firing either event.
  // The next destination can equal the URL at the last open.
  const earlierPiano = location.href;
  location.search='?port=15&effort=73';
  assert.notEqual(location.href,earlierPiano);
  location.href=earlierPiano;
  events.popstate();
  flush();
  location.hash='';
  events.hashchange();
  assert.deepEqual(visits,['?port=7&stroke=reverse#mandolin','#piano',
    '?port=7&stroke=reverse#mandolin','?port=22&effort=44#piano',
    '?port=15&effort=36#piano','?port=15&effort=36#piano','?port=15&effort=36']);
});

test('changing instruments keeps the previous gesture in browser history', () => {
  for (const local of [false,true]) {
    const drive = 'port=7&effort=37&stroke=reverse&hardness=24&contact=67';
    const initial = local ? 'file:///Lab.html#mandolin?'+drive :
      'https://vibes-lab.madfam.io/?family=plucked&'+drive+'#mandolin';
    const stack = [new URL(initial)];
    const location = {
      get href() { return stack.at(-1).href; },
      get hash() { return stack.at(-1).hash; },
      set hash(next) { const path = new URL(this.href); path.hash = next; stack.push(path); },
      get protocol() { return stack.at(-1).protocol; },
      get search() { return stack.at(-1).search; }
    };
    const history = {replaceState: (_,title,path) => { stack[stack.length-1] = new URL(path); }};
    const selection = vm.runInNewContext(readFileSync(join(__dirname,'web/physical-nodes.js'),'utf8')+'\nPhysicalSelection',
      {location,history,URL,URLSearchParams});
    selection.open('piano');
    assert.equal(location.hash,'#piano');
    assert.equal(location.search,local ? '' : '?family=plucked');
    selection.update({port:39});
    assert.equal(stack.length,2);
    stack.pop();
    assert.equal(location.href,initial);
    assert.equal(selection.read().get('stroke'),'reverse');
  }
});

function addresses(local) {
  const frame = url => ({url,state:null});
  const stack = [frame(new URL(local ? 'file:///Lab.html#theremin?port=33' :
    'https://vibes-lab.madfam.io/?family=instruments&port=33#theremin'))];
  let index = 0, writes = 0, refuse = false;
  const location = {
    get href() {return stack[index].url.href;},
    get hash() {return stack[index].url.hash;},
    get search() {return stack[index].url.search;},
    get protocol() {return stack[index].url.protocol;},
    set hash(value) {
      const url = new URL(this.href);
      url.hash = value;
      stack.splice(++index,stack.length,frame(url));
    }
  };
  const history = {
    get state() {return stack[index].state;},
    replaceState(state,title,path) {
      if (refuse) throw Object.assign(Error('History busy'),{name:'SecurityError'});
      stack[index] = {url:new URL(path),state};
      writes++;
    }
  };
  const timers = new Set(), events = {};
  const selection = vm.runInNewContext(readFileSync(join(__dirname,'web/physical-nodes.js'),'utf8')+'\nPhysicalSelection',{
    location,history,URL,URLSearchParams,
    addEventListener(type,fn) {events[type]=fn;},
    setTimeout(fn) {timers.add(fn);return fn;},
    clearTimeout(fn) {timers.delete(fn);}
  });
  return {selection,stack, count:() => writes, deny:value => {refuse=value;},
    go(n) {index+=n;events.popstate();},
    settle() {for (const fn of [...timers]) {timers.delete(fn);fn();}}};
}

test('rapid edits combine the latest drive, node and port without crossing history entries', () => {
  for (const local of [false,true]) {
    const {selection,stack,count,go,settle} = addresses(local);
    for (let i=0;i<160;i++) {
      selection.update({port:i%61});
      selection.update({node:i%2 ? 'act' : 'input',effort:i%99+1});
      const query = selection.read();
      assert.equal(query.get('port'),String(i%61));
      assert.equal(query.get('effort'),String(i%99+1));
      assert.equal(query.get('node'),i%2 ? 'act' : 'input');
    }
    assert.ok(count() < 50);
    assert.equal(stack.length,1);
    selection.open('trumpet');
    assert.equal(selection.read().has('effort'),false);
    selection.update({port:4});
    go(-1);
    assert.equal(selection.read().get('port'),'37');
    assert.equal(selection.read().get('node'),'act');
    selection.update({port:19,node:null});
    go(1);
    settle();
    assert.equal(selection.read().get('port'),'4');
    go(-1);
    assert.match(stack[0].url.href,/port=19/);
    assert.equal(selection.read().has('node'),false);
    if (!local) assert.equal(selection.read().get('family'),'instruments');
    assert.equal(stack.length,2);
  }
});

test('a browser refusing a history write cannot discard the requested note', () => {
  const {selection,deny,settle,stack} = addresses(false);
  selection.update({port:4});
  deny(true);
  selection.update({port:17});
  selection.update({node:'act',effort:41});
  assert.equal(selection.read().get('port'),'17');
  assert.equal(stack[0].url.searchParams.get('port'),'4');
  deny(false);
  settle();
  const query = stack[0].url.searchParams;
  assert.deepEqual([query.get('port'),query.get('node'),query.get('effort')],['17','act','41']);
});

function selectors(initial) {
  const location = new URL('https://vibes-lab.madfam.io/?port=62&node='+initial+'#classical-guitar');
  const history = {replaceState: (_,title,path) => { location.href = path.href; }};
  const element = () => ({
    dataset:{}, append(){}, replaceChildren(){}, setAttribute(){},
  });
  const ui = {pNodes:element(),pNode:element(),pFollow:element(),pCount:element(),pMeaning:element()};
  const nodes = vm.runInNewContext(readFileSync(join(__dirname,'web/physical-nodes.js'),'utf8')+'\nPhysicalNodes',
    {ui,location,history,element,URL,URLSearchParams,Option:class {},short:value=>value.toFixed(3),
      PhysicalPlots:{connections(){}}});
  return {ui,nodes,location};
}

test('tuning preserves the inspected node and separates driven, sympathetic and silent branches', async () => {
  const {prepareGesture:prepare} = await import(new URL('../playing/gesture.mjs',root));
  const {ui,nodes,location} = selectors('act');
  let voice = prepare(program,port,settings);
  const follow = nodes.setup(program.instrument,wiring,() => voice.ids[0],() => voice);
  const visit = id => {ui.pNode.value = id;ui.pNode.onchange();};
  follow();
  assert.equal(ui.pNode.value,'act');
  assert.match(ui.pMeaning.textContent,/68\.000% effort/);
  follow();
  assert.equal(location.searchParams.has('node'),false);
  const f = voice.f0;
  voice = prepare(program,port,{...settings,cents:-1200,velocity:0.25});
  follow(true);
  assert.ok(ui.pMeaning.textContent.startsWith((f/2).toFixed(3)+' Hz driven · '+f.toFixed(3)+' Hz original'));
  visit('input');
  assert.ok(ui.pMeaning.textContent.startsWith(voice.f0.toFixed(3)+' Hz'));
  assert.equal(location.searchParams.get('node'),'input');
  visit('probe');
  assert.match(ui.pMeaning.textContent,/25\.000% effort/);
  const sound = new Set(voice.waves.map(w=>w.source));
  for (const [i,id] of wiring.elements.entries()) {
    if (voice.ids.includes(i)) continue;
    visit(id);
    assert.ok(ui.pMeaning.textContent.startsWith(sound.has(i) ? 'Sympathetic response' : 'Inactive'));
  }
  follow({type:'click'});
  assert.equal(ui.pNode.value,wiring.elements[voice.ids[0]]);
});

test('following the vibrating element overrides a node embedded in an offline lab', async () => {
  const {prepareGesture:prepare} = await import(new URL('../playing/gesture.mjs',root));
  const {ui,nodes,location} = selectors('act');
  const voice = prepare(program,port,settings);
  const follow = nodes.setup(program.instrument,wiring,() => voice.ids[0],() => voice,'act');
  follow();
  assert.equal(ui.pNode.value,'act');
  follow();
  assert.equal(ui.pNode.value,wiring.elements[voice.ids[0]]);
  assert.equal(location.searchParams.get('node'),'');
});

test('an offline file keeps its original defaults for resets at a different position', async () => {
  const point = {port:7,node:'act',stroke:'reverse',contact:67};
  const instruments = ['mandolin','trumpet'].map(slug => ({slug,name:{en:slug}}));
  const ui = {catalogue:{textContent:JSON.stringify({instruments})},point:{textContent:JSON.stringify(point)},
    title:{focus(){}},fallback:{},tagline:{},recover:{}};
  const location = new URL('file:///Lab.html#mandolin?port=8&stroke=together&contact=default');
  const history = {replaceState: (_,title,url) => {location.href=url.href;}};
  const events = {}, visits = [];
  const lab = {bind(){},close(){},open(row,saved,embedded) {visits.push([row.slug,saved,embedded]);}};
  const scope = {ui,location,history,URL,URLSearchParams,Blob,synthesis(){},
    createPhysicalLab:()=>lab,stopPreview(){},status(){},document:{},
    window:{scrollTo(){},addEventListener(name,fn){events[name]=fn;}}};
  for (const file of ['physical-nodes','portable']) {
    vm.runInNewContext(readFileSync(join(__dirname,'web/'+file+'.js'),'utf8'),scope);
  }
  await new Promise(resolve=>setImmediate(resolve));
  location.hash = '#mandolin?port=7&node=&stroke=together&contact=default';
  await events.hashchange();
  assert.equal(location.hash,'#mandolin?port=7&node=&stroke=together&contact=default');
  location.hash = '#trumpet';
  await events.hashchange();
  assert.deepEqual(structuredClone(visits),[
    ['mandolin',null,point],['mandolin',point,point],['trumpet',null,null]
  ]);
});

test('the full envelope reports the first 90% crossing of actual 5 ms RMS', () => {
  const {envelope} = vm.runInNewContext(
    readFileSync(join(__dirname,'web/physical-plots.js'),'utf8')+'\nPhysicalPlots');
  for (const rate of [48000,96000,192000]) {
    const window = rate*0.005;
    const channel = new Float32Array(4*window);
    channel.fill(-0.89,0,window);
    channel.fill(0.92,window,2*window);
    channel.fill(-1,2*window,3*window);
    channel.fill(0.5,3*window,4*window);
    const levels = envelope(channel,rate);
    assert.equal(levels.top,1);
    assert.equal(levels.mark,window*1.5);
    assert.equal(levels.step,window);
    assert.equal(levels.rms[3],0.5);
    assert.equal(envelope(new Float32Array(1000),rate).mark,null);
    channel.fill(0);
    channel[0] = -1;
    channel.fill(0.5,2*window,2*window+3);
    assert.equal(envelope(channel.subarray(0,2*window+3),rate).mark,2*window+1);
  }
});

if (process.env.VIBES_TEST_RELEASE) {
  test('instantaneous partials follow pitch bends, hand sweeps and individual entrance times', async () => {
    const {gunzipSync} = require('node:zlib');
    const {prepareGesture:prepare} = await import(new URL('../playing/gesture.mjs',root));
    const {frequency} = await import(root+'phrasing.mjs');
    const {observer} = await import(root+'motion.mjs');
    const portable = vm.runInNewContext(playerCode+'\nsynthesis().api');
    const {partials} = vm.runInNewContext(
      readFileSync(join(__dirname,'web/physical-plots.js'),'utf8')+'\nPhysicalPlots');
    for (const [slug,index,extra] of [
      ['tabla',2,{}],
      ['theremin',33,{sweep:{to:45,ms:180}}],
      ['mandolin',7,{stroke:'reverse',contact:0.67}],
    ]) {
      const file = join(process.env.VIBES_TEST_RELEASE,'instruments',slug+'.program.json.gz');
      const score = JSON.parse(gunzipSync(readFileSync(file)));
      const voice = prepare(score,index,{...settings,...extra});
      const observe = observer(voice);
      for (const time of [0.005,0.091,0.001,0.21]) {
        const field = observe(time);
        const current = partials({voice,api:{frequency}},field);
        assert.deepEqual(current,partials({voice,api:portable},field));
        assert.equal(current.length,voice.waves.length);
        for (const [i,p] of current.entries()) {
          const wave = voice.waves[i];
          const expected = field.sweep ? field.sweep.hz*wave.harmonic : frequency(wave,time,voice.c);
          assert.equal(p.instant_hz,expected);
          assert.equal(p.hz,field.sweep ? expected : wave.hz);
          assert.equal(p.gain,field.levels[i]);
          if (wave.delay > time) assert.equal(p.gain,0);
        }
        if (slug === 'tabla' && time === 0.005) assert.ok(current.some(p => p.instant_hz > 1.07*p.hz && p.gain));
        if (slug === 'mandolin' && time === 0.001) assert.ok(voice.waves.some(w => w.delay > time));
      }
    }
  });

  test('every staged program maps its graph and produces a non-silent, reversible opening', async () => {
    const {gunzipSync} = require('node:zlib');
    const {createHash} = require('node:crypto');
    const {prepareGesture:prepare} = await import(new URL('../playing/gesture.mjs',root));
    const {observer} = await import(root+'motion.mjs');
    const {Renderer} = await import(root+'audio.mjs');
    const path = process.env.VIBES_TEST_RELEASE;
    const {instruments} = JSON.parse(readFileSync(join(path,'instruments.json')));
    assert.equal(new Set(instruments.map(i=>i.slug)).size,62);
    assert.deepEqual(instruments.filter(i=>i.rank).map(i=>i.rank),Array.from({length:50},(_,i)=>i+1));
    const portable = portableWorker();
    const replays = instruments.filter(row => row.validation?.replay);
    const bars = replays.filter(row => row.development);
    const revised = replays.filter(row => row.evidence.omission.update.improved || row.evidence.omission.update.worse);
    assert.deepEqual(bars.map(row => row.slug).sort(),['glockenspiel','marimba','vibraphone','xylophone']);
    assert.deepEqual(revised.map(row => row.slug).sort(),['bassoon','electric-guitar','harmonica','saxophone']);
    assert.equal(replays.length,43);
    assert.equal(replays.reduce((n,row) => n+row.validation.pairs,0),547);
    assert.equal(bars.reduce((n,row) => n+row.validation.pairs,0),24);
    assert.equal(bars.reduce((n,row) => n+row.development.matched,0),109);
    assert.equal(revised.reduce((n,row) => n+row.evidence.omission.matched,0),281);
    assert.equal(revised.reduce((n,row) => n+row.evidence.omission.update.improved,0),197);
    assert.equal(revised.reduce((n,row) => n+row.evidence.omission.update.worse,0),32);
    assert.equal(instruments.filter(row => row.development).length,4);
    const contacts = instruments.flatMap(row => Object.values(row.evidence?.positions ?? {}));
    assert.equal(contacts.length,767);
    for (const [key,count] of Object.entries({omitted:2193,reserved:547,exploratory:110,strikes:121,longer:112})) {
      assert.equal(contacts.reduce((total,entry) => total+(entry[key]?.count ?? 0),0),count);
    }
    assert.equal(instruments.reduce((n,row) => n+(row.validation?.pairs || 0),0),547);
    const {hasCourses} = await import(new URL('../playing/stroke.mjs',root));
    const scope = {};
    vm.runInNewContext(readFileSync(join(__dirname,'web/physical.js'),'utf8'),scope);
    let positions = 0, winds = 0, notes = 0, strummed = 0;

    for (const row of instruments) {
      const read = type => gunzipSync(readFileSync(join(path,'instruments',row.slug+'.'+type+'.json.gz')));
      const bytes = read('program');
      assert.equal(bytes.length,row.bytes);
      assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256);
      const program = JSON.parse(bytes);
      const net = program.instrument;
      if (hasCourses(net)) {
        const port = net.ports.findIndex(p=>p.sources.length>1);
        assert.ok(scope.hasContact(net,port));
        for (const stroke of ['forward','reverse']) {
          const control = {...settings,stroke,contact:0.67,hardness:0.24,velocity:0.37};
          const voice = prepare(program,port,control);
          assert.equal(voice.crossings.length,net.ports[port].sources.length);
          const expected = new Renderer(voice).read(4802);
          const heard = portable(program,port,control).channels;
          for (const [i,ch] of expected.entries()) {
            assert.deepEqual(Buffer.from(heard[i].buffer,0,ch.byteLength),Buffer.from(ch.buffer),row.slug);
          }
        }
        strummed++;
      }
      const force = net.response?.gestures?.find(g => g.name === 'main')?.touch;
      assert.equal(force?.length === 2,revised.includes(row),row.slug);
      if (row.slug === 'electric-guitar') {
        assert.deepEqual(force,[0.3,0.6]);
        assert.deepEqual(Object.keys(row.evidence.signals).sort(),['clean','main']);
        for (const velocity of force) {
          const output = [];
          for (const technique of ['main','clean']) {
            const control = {...settings,velocity,technique};
            const audible = portable(program,row.start,control).channels;
            const sample = new Renderer(prepare(program,row.start,control)).read(4802);
            for (const [i,lane] of sample.entries()) {
              assert.deepEqual(Buffer.from(audible[i].buffer,0,lane.byteLength),Buffer.from(lane.buffer),technique);
            }
            output.push(Buffer.from(audible[0].buffer));
          }
          assert.ok(!output[0].equals(output[1]));
        }
      }
      if (row.comparison) {
        const refs = Object.values(row.evidence.references).flat();
        assert.equal(refs.length,row.comparison.comparisons);
        assert.ok(refs.every(ref => ref.page.startsWith('https://') && ref.licence === 'CC0-1.0'));
        assert.equal(row.comparison.window_ms,row.slug === 'mandolin' ? 210 : 740);
      }
      if (row.slug === 'theremin') {
        const {sweepAt} = await import(root+'perform.mjs');
        const {wav} = await import(root+'audio.mjs');
        assert.equal(net.ports.length,61);
        const scope = {};
        vm.runInNewContext(readFileSync(join(__dirname,'web/physical.js'),'utf8'),scope);
        assert.equal(scope.handPathCSV({voice:prepare(program,33,settings)}),null);
        for (const [from,to,ms,rate] of [[33,45,1000,48000],[60,0,100,96000],[0,60,2400,192000]]) {
          const control = {...settings,seconds:ms/1000+0.12,rate,sweep:{to,ms}};
          const made = prepare(program,from,control);
          const mid = sweepAt(made,ms/2000);
          if (from===33) assert.ok(Math.abs(mid.hz-605.45925)<0.001);
          assert.deepEqual(observer(made)(ms/2000).sweep,mid);
          const csv = scope.handPathCSV({voice:made,api:{sweepAt}});
          const rows = csv.trimEnd().split('\r\n').slice(1).map(line=>line.split(',').map(Number));
          assert.equal(rows.length,Math.max(4,Math.ceil(2400/ms))*ms+1);
          assert.deepEqual(rows[0].slice(0,5),[from,to,0,mid.fromMm,0]);
          assert.deepEqual(rows.at(-1).slice(0,3),[from,to,ms]);
          assert.ok(Math.abs(rows.at(-1)[3]-mid.toMm)<1e-10);
          assert.equal(rows.at(-1)[4],1);
          for (const [j,v] of rows.entries()) {
            assert.ok(v.every(Number.isFinite));
            assert.ok(Math.abs(v[5]*v[6]-1000)<1e-8);
            if (j) assert.ok(v[2]>rows[j-1][2] && v[4]>rows[j-1][4] && v[7]>rows[j-1][7]);
          }
          const total = made.f0*(ms/1000+made.c.phrase.phase.at(-1));
          assert.ok(Math.abs(total-rows.at(-1)[7])<1e-7);
          assert.ok(Math.abs(sweepAt(made,ms/1000+0.1).hz-net.systems[to].hz)<0.00001);
          const rendered = portable(program,from,control,true);
          const engine = new Renderer(made);
          const expected = wav(engine.read(engine.remaining),control.rate);
          assert.deepEqual(Buffer.from(rendered.pcm),Buffer.from(expected));
        }
      }
      if (row.slug === 'reed-organ') {
        assert.equal(net.ports.length,49);
        for (const [i,port] of net.ports.entries()) {
          const main = prepare(program,i,{...settings,register:false});
          const both = prepare(program,i,settings);
          assert.equal(main.f0,both.f0);
          assert.deepEqual(main.ids,[port.sources[0]]);
          assert.deepEqual(both.ids,port.sources);
          assert.equal(both.ids.length,2);
        }
        const {wav} = await import(root+'audio.mjs');
        const takes = [];
        for (const register of [false,true]) {
          const control = {...settings,register,airRiseMs:300,seconds:0.5,rate:96000};
          const rendered = portable(program,12,control,true);
          const engine = new Renderer(prepare(program,12,control));
          const expected = wav(engine.read(engine.remaining),control.rate);
          assert.deepEqual(Buffer.from(rendered.pcm),Buffer.from(expected));
          takes.push(Buffer.from(rendered.pcm));
        }
        assert.ok(!takes[0].equals(takes[1]));
      }
      if (row.slug === 'synthesizer') {
        const {wav} = await import(root+'audio.mjs');
        const fingerprints = new Set();
        for (const oscillatorMix of [0,0.37,0.5,1]) {
          const control = {...settings,oscillatorMix,rate:96000,seconds:0.5};
          const rendered = portable(program,24,control,true);
          const engine = new Renderer(prepare(program,24,control));
          const expected = wav(engine.read(engine.remaining),control.rate);
          assert.deepEqual(Buffer.from(rendered.pcm),Buffer.from(expected));
          fingerprints.add(createHash('sha256').update(expected).digest('hex'));
        }
        assert.equal(fingerprints.size,4);
        const c5 = row.evidence.references[24][0];
        assert.equal(c5.paths.saw.overlap,0.985434);
        assert.equal(c5.paths.pulse.model_t90_ms,7.5);
      }
      const original = read('graph');
      assert.equal(createHash('sha256').update(original).digest('hex'),row.source);
      // The compiler's canonical JSON renders -0.0 as 0. Preserve the
      // published bytes for the digest above and compare numeric values here.
      const graph = JSON.parse(original,(_,v)=>Object.is(v,-0) ? 0 : v);
      const ids = new Map(graph.nodes.map(n=>[n.id,n]));
      const links = JSON.parse(read('nodes'));
      assert.equal(ids.get(graph.outputs.voice).type,'perform');
      assert.equal(net.origin.commit,row.assembly);
      assert.equal(net.origin.slug,row.slug);
      assert.equal(net.ports.length,row.ports);
      assert.deepEqual(links.elements.map(id=>ids.get(id).params.system),net.systems);
      positions += net.ports.length;
      const voice = prepare(program,row.start,settings);
      const observe = observer(voice);
      notes += row.comparison?.comparisons || 0;
      if (['lip','bellows','jet','single-reed','double-reed','flue','breath'].includes(row.action)) {
        winds++;
        const control = {...settings,airRiseMs:row.comparison?.alternate?.rise_ms || 600};
        const driven = prepare(program,row.start,control);
        assert.equal(driven.f0,voice.f0);
        const prefix = new Renderer(driven).read(4802);
        const output = portable(program,row.start,control).channels;
        for (const [i,lane] of prefix.entries()) {
          assert.deepEqual(Buffer.from(output[i].buffer,0,lane.byteLength),Buffer.from(lane.buffer),row.slug);
        }
      }
      const before = observe(0.05).span.map(s=>s.points.slice());
      observe(0.13);
      assert.ok(before.length && before.every(line=>line.every(Number.isFinite)),row.slug);
      assert.deepEqual(observe(0.05).span.map(s=>s.points),before,row.slug);
      const opening = new Renderer(voice).read(4802);
      assert.equal(opening.length,2);
      const output = portable(program,row.start,settings).channels;
      for (const [i,lane] of opening.entries()) {
        assert.deepEqual(Buffer.from(output[i].buffer,0,lane.byteLength),Buffer.from(lane.buffer),row.slug);
      }
      for (const lane of opening) {
        assert.ok(lane.every(x=>Number.isFinite(x) && Math.abs(x)<1),row.slug);
        assert.ok(lane.some(x=>Math.abs(x)>1e-6),row.slug);
      }
    }
    assert.equal(positions,3575);
    assert.equal(strummed,6);
    assert.equal(winds,19);
    assert.equal(notes,110);
  });
}

const spectrum = require('./web/physical-spectrum.js');

test('a non-bin-centred tone has the same pressure amplitude at all three spans', () => {
  const rate = 48000;
  const wave = Float32Array.from({length:rate}, (_,i) => 0.12+0.25*Math.sin(2*Math.PI*783.991*i/rate));
  for (const ms of [32,96,320]) {
    const s = spectrum.analyse(wave,rate/2,ms);
    assert.equal(s.length,48*ms);
    assert.equal(s.first,rate/2-24*ms);
    assert.equal(s.step,rate/s.size);
    assert.ok(Math.abs(s.peak.hz-783.991)<0.04);
    assert.ok(Math.abs(s.peak.dbfs-20*Math.log10(.25))<0.001);
    const v = spectrum.probe(s,783.991);
    assert.equal(v.hz,783.991);
    assert.ok(Math.abs(v.dbfs-20*Math.log10(.25))<0.001);
  }
});

test('a held frequency is independent of the strongest peak, frame and other windows', () => {
  const wave = Float32Array.from({length:48000}, (_,i) => {
    const x = 2*Math.PI*440*i/48000;
    return i<24000 ? .3*Math.sin(x) : .02*Math.sin(x)+.2*Math.sin(2*x);
  });
  const first = spectrum.analyse(wave,0,96);
  const last = spectrum.analyse(wave,wave.length-1,96);
  assert.equal(first.first,0);
  assert.equal(last.first+last.length,wave.length);
  assert.ok(Math.abs(first.peak.hz-440)<.05);
  assert.ok(Math.abs(last.peak.hz-880)<.05);
  assert.ok(Math.abs(spectrum.probe(first,440).dbfs-20*Math.log10(.3))<.01);
  assert.ok(Math.abs(spectrum.probe(last,440).dbfs-20*Math.log10(.02))<.01);
  assert.ok(Math.abs(spectrum.probe(last,880).dbfs-last.peak.dbfs)<.01);
});

test('each exported bin agrees with a direct transform including DC and Nyquist', () => {
  const wave = Float32Array.from({length:1536}, (_,i) => Math.sin(i*0.45)*.11+Math.cos(.03*i*i)*.2+(i%2)*.04);
  const slice = spectrum.analyse(wave,20,32);
  const rows = spectrum.csv(slice).trim().split('\r\n').slice(1);
  assert.equal(rows.length,2049);
  const mean = wave.reduce((s,v) => s+v,0)/wave.length;
  for (const k of [0,1,2,35,293,1755,2047,2048]) {
    let a = 0, b = 0, sum = 0;
    for (let i=0; i<wave.length; ++i) {
      const gain = Math.sin(Math.PI*i/(wave.length-1))**2;
      const x = (wave[i]-mean)*gain;
      sum += gain;
      a += x*Math.cos(2*Math.PI*i*k/4096);
      b += x*Math.sin(2*Math.PI*i*k/4096);
    }
    const expected = Math.hypot(a,b)*(k===0 || k===2048 ? 1 : 2)/sum;
    const fields = rows[k].split(',');
    assert.equal(fields.length,12);
    assert.equal(+fields[8],k);
    assert.equal(+fields[9],48000*k/4096);
    assert.ok(Math.abs(+fields[10]-expected)<1e-12);
    assert.ok(Math.abs(+fields[11]-20*Math.log10(expected))<1e-7);
  }
});

test('silence has no spectral peak or fabricated level and a bad window is rejected', () => {
  const wave = new Float32Array(48000);
  const slice = spectrum.analyse(wave,11000,96);
  assert.equal(slice.peak,null);
  assert.equal(spectrum.probe(slice,220).dbfs,null);
  assert.equal(spectrum.csv(slice).includes('Infinity'),false);
  for (const hz of [NaN,-1,0,19.999,20001,Infinity]) assert.equal(spectrum.probe(slice,hz),null);
  for (const frame of [-1,.5,wave.length]) assert.throws(() => spectrum.analyse(wave,frame,32),RangeError);
  assert.throws(() => spectrum.analyse(wave,0,70),RangeError);
  assert.throws(() => spectrum.analyse(wave,0,32,96000),RangeError);
  assert.throws(() => spectrum.analyse(wave.slice(0,1500),0,32),RangeError);
  wave[30]=NaN;
  assert.throws(() => spectrum.analyse(wave,0,32),RangeError);
});

const meter = require('./web/take-worker.js');
function tone(t,loss=3,delay=0.05) {
  t = Math.max(0,t-delay);
  return 0.28*Math.sin(2*Math.PI*440*t)*Math.exp(-loss*t);
}
function recording(hz=48000,channels=1,signal=tone,format=1) {
  const bytes = format===1 ? 2 : 4, size = hz*channels*bytes;
  const audio = Buffer.alloc(44+size);
  audio.write('RIFF'); audio.writeUInt32LE(size+36,4);
  audio.write('WAVEfmt ',8); audio.writeUInt32LE(16,16);
  audio.writeUInt16LE(format,20); audio.writeUInt16LE(channels,22);
  audio.writeUInt32LE(hz,24); audio.writeUInt32LE(hz*channels*bytes,28);
  audio.writeUInt16LE(bytes*channels,32); audio.writeUInt16LE(bytes*8,34);
  audio.write('data',36); audio.writeUInt32LE(size,40);
  for (let i=0; i<hz; ++i) for (let c=0; c<channels; ++c) {
    const value = signal===tone ? tone(i/hz) : signal(i/hz,c);
    const offset = 44+(i*channels+c)*bytes;
    if (format===1) audio.writeInt16LE(Math.round(value*32768),offset);
    else audio.writeFloatLE(value,offset);
  }
  return audio.buffer;
}

test('isolated WAV comparison reproduces the Python field-kit grid at six rates', async () => {
  // Independent bench.meter.acquire and design.compare.metrics values for the
  // pulses above, rounded to six places by the Python reference implementation.
  const mono = Float32Array.from({length:48000},(_,i)=>tone(i/48000,6,0.02));
  for (const [rate,shape,level] of [
    [24000,.268504,6.890718], [44100,.152440,6.890752], [48000,.151869,6.890746],
    [88200,.156720,6.890772], [96000,.157676,6.890759], [192000,.160194,6.890758],
  ]) {
    const take = await meter.analyse(recording(rate));
    const {metrics,reference,model,previews} = meter.match([mono,mono],take);
    assert.equal(reference.onset_ms,2308/48);
    assert.equal(model.onset_ms,868/48);
    assert.equal(reference.rise_ms,7.5);
    assert.ok(Math.abs(reference.strongest_320ms_hz-440)<0.1);
    assert.equal(reference.envelope_db.length,164);
    assert.ok(Math.abs(metrics.bands_db-shape)<1e-6);
    assert.ok(Math.abs(metrics.level_db-level)<1e-6);
    assert.ok(metrics.overlap>0.99999);
    assert.equal(previews.length,2);
    for (const wave of previews) {
      assert.equal(wave.length,39360);
      assert.equal(wave[0],0);
      assert.equal(wave.at(-1),0);
      assert.ok(wave.every(x=>Math.abs(x)<0.12501));
    }
  }
});

test('reject malformed, silent, short and overloaded takes before comparison', async () => {
  assert.throws(()=>meter.read(new ArrayBuffer(43)),/WAV/);
  const file = recording();
  assert.throws(()=>meter.read(file.slice(0,-8)),/size/);
  assert.throws(()=>meter.read(recording(16000)),/sample rate/);
  assert.throws(()=>meter.read(recording(48000,3)),/stereo/);
  assert.throws(()=>meter.read(recording(48000,1,()=>0.32)),/No clear/);
  assert.throws(()=>meter.read(recording(48000,1,()=>-1)),/clips/);
  assert.throws(()=>meter.read(recording(48000,1,()=>Infinity,3)),/WAV/);
  await assert.rejects(meter.analyse(recording(48000,1,t=>tone(t,2,0.9))),/820 ms/);
  const bytes = new DataView(file);
  bytes.setUint32(24,96000,true); bytes.setUint32(28,192000,true);
  assert.throws(()=>meter.read(file),/seconds/);
});

test('opposite channels and floating-point WAVs preserve the isolated left signal', async () => {
  const {ref,info} = await meter.analyse(recording(48000,2,(t,c)=>tone(t)*(c?-1:1),3));
  assert.equal(info.channel,'left');
  assert.equal(info.format,'float');
  assert.ok(info.flags.join(' ').includes('cancellation'));
  assert.ok(Math.abs(ref.stats.strongest_320ms_hz-440)<0.1);
});

test('offline worker compares a 24-bit model export without changing the model channels', async () => {
  const {prepareGesture:prepare} = await import(new URL('../playing/gesture.mjs',root));
  const {Renderer,wav} = await import(root+'audio.mjs');
  const plan = prepare(program,port,{...settings,seconds:1.6});
  const channels = new Renderer(plan).read(76800);
  const copy = channels.map(x=>x.slice());
  const bytes = wav(channels,48000).buffer;
  const messages = [], self = {postMessage:v=>messages.push(v)};
  vm.runInNewContext(takeCode+'\ncompareRecording()', {self});
  await self.onmessage({data:{bytes}});
  assert.equal(messages[0].ready,true);
  await self.onmessage({data:{channels,id:8}});
  assert.equal(messages[1].id,8);
  assert.equal(messages[1].result.reference.bits,24);
  assert.ok(messages[1].result.metrics.overlap>0.99999);
  assert.deepEqual(channels,copy);
});
