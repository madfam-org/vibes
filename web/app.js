// Draw and inspect the keystone's actual nodes. All modal weights come from the same-origin service.
const pitch = note => ui.reference.valueAsNumber * 2 ** ((note - 69) / 12);
const isTwin = () => ui.input.value === 'twin';
const hasGuitar = () => catalog.geometry?.slug === 'fretted-neck-assembly'
  && catalog.geometry.preset === 'classical-650' && catalog.targets.length > 0;
const narrow = matchMedia('(max-width:620px)');
let catalog, source, data, selected, pending, serial = 0;

async function get(url, signal) {
  const res = await fetch(url, {signal});
  const result = await res.json();
  if (!res.ok) throw Error(result.error || 'The lab could not read the sound complex.');
  if (url === '/api/v1/complexes?view=index') {
    result.excerpts = Number(res.headers.get('X-Vibes-Excerpts')) > 0;
  }
  return result;
}

const instrumentUrl = (slug,view) => '/api/v1/instruments?slug='+encodeURIComponent(slug)
  +(view ? '&view='+view : '');
const Physical = createPhysicalLab({
  index:() => get('/api/v1/instruments'),
  async runtime() {
    const [voice,motion,stroke,{prepareGesture},{frequency}] = await Promise.all([
      import('/instruments/player/perform.mjs'),import('/instruments/player/motion.mjs'),
      import('/instruments/playing/stroke.mjs'),import('/instruments/playing/gesture.mjs'),
      import('/instruments/player/phrasing.mjs')
    ]);
    return {...voice,...motion,...stroke,prepare:prepareGesture,frequency};
  },
  worker:() => new Worker('/physical-worker.mjs',{type:'module'}),
  compare:() => new Worker('/take-worker.js'),
  async program(row,signal) {
    const response = await fetch(instrumentUrl(row.slug),{signal,redirect:'error'});
    if (!response.ok) throw Error('Unable to open the instrument program.');
    return response.arrayBuffer();
  },
  nodes:(slug,signal) => get(instrumentUrl(slug,'nodes'),signal),
  files:row => ({program:instrumentUrl(row.slug),graph:instrumentUrl(row.slug,'graph')}),
  async player(row,point,signal,playerRevision) {
    const res = await fetch(instrumentUrl(row.slug,'player'),{signal,redirect:'error'});
    if (!res.ok) throw Error('The offline lab could not be loaded. Save the graph and try again.');
    const page = await res.text();
    const slot = 'id="point">{}</script>';
    if (!page.includes(slot) || res.headers.get('X-Vibes-Program') !== row.sha256 ||
        res.headers.get('X-Vibes-Player') !== playerRevision) {
      throw Error('This release has changed. Reload the lab before saving.');
    }
    // Keep the current controls local. The script hash covers code only.
    const data = JSON.stringify(point).replaceAll('<','\\u003c');
    return new Blob([page.replace(slot,() => 'id="point">'+data+'</script>')],{type:'text/html'});
  }
});

function positions() {
  return catalog.targets.filter(p => p.target.playable === ui.string.value);
}

function stops() {
  const last = ui.fret.value || '5';
  ui.fret.replaceChildren(...positions().map((p,i) => new Option(i ? String(i) : 'Open', i)));
  ui.fret.value = positions()[last] ? last : '0';
}

function pickSource() {
  const supported = source.excitation.role === 'string';
  const study = studyOf(source);
  ui.frequency.value = study.hz;
  ui.profile.textContent = study.duration_s
    ? 'Preview · '+study.duration_s+' s · '+Math.round(100*study.noise)+'% filtered noise'
      + (study.end_ratio === 1 ? '' : ' · sweeps to ×'+study.end_ratio)
      + (study.pulse_hz ? ' · '+study.pulse_hz+' Hz pulse' : '')
    : '';
  ui.input.options[0].disabled = !supported || !hasGuitar();
  ui.input.closest('label').hidden = ui.input.options[0].disabled;
  if (ui.input.options[0].disabled) ui.input.value = 'free';
  ui.lengthField.hidden = !supported;
  configureListening();
  selected = fitted(source) ? source.graph.outputs.voice : source.graph.nodes.find(node => node.type === 'resonate').id;
  changeInput();
}

function changeInput() {
  ui.twin.hidden = !isTwin();
  ui.free.hidden = isTwin();
  ui.export.querySelector('span').textContent = isTwin() ? 'Export for Nuit.one' : 'Save response';
  const count = catalog.complexes.filter(s => s.excitation.role === 'string').length;
  ui.help.textContent = isTwin()
    ? `Includes ${count} ${count === 1 ? 'pluck' : 'plucks'} across ${catalog.targets.length} positions at this tuning.`
    : 'Save this independent frequency response as JSON.';
  refresh();
}

function valid(el) {
  if (!el.checkValidity()) throw Error(el.labels?.[0]?.textContent + ' — ' + el.validationMessage);
  return el.valueAsNumber;
}

async function refresh() {
  stopPreview();
  clearInspection();
  const id = ++serial;
  clearTimeout(pending);
  disablePreviews();
  status();
  const params = new URLSearchParams({complex: source.slug});
  try {
    if (isTwin()) {
      valid(ui.reference);
      ui.tuning.value = ui.reference.value;
      const pos = positions()[ui.fret.value];
      params.set('frequency_hz', pitch(pos.note));
      params.set('length_mm', pos.length_mm);
      ui.span.textContent = short(pos.length_mm) + ' mm vibrating length';
    } else {
      params.set('frequency_hz', valid(ui.frequency));
      if (!ui.lengthField.hidden) params.set('length_mm', valid(ui.length));
    }
    pending = setTimeout(async () => {
      try {
        const response = await get('/api/v1/response?' + params);
        if (id !== serial) return;
        data = response;
        document.querySelector('section').hidden = false;
        drawGraph();
        plot();
        ui.listen.disabled = ui.export.disabled = false;
        listeningRange();
      } catch (err) {
        if (id === serial) fail(err);
      }
    }, 50);
  } catch (err) { fail(err); }
}
function fail(err) {
  status(err.message || 'Could not read the frequency response.');
  document.querySelector('section').hidden = true;
  disablePreviews();
}

function describe(node) {
  const p = node.params;
  switch (node.type) {
    case 'drive': return ['Drive',short(data.fundamental_hz)+' Hz',isTwin()
      ? 'The twin supplies the target and vibrating length. The reference frequency sets the tuning.'
      : 'The probe supplies a frequency independently of an instrument.'];
    case 'pluck': return ['Pluck',p.from_saddle_mm+' mm','The distance from the saddle determines how strongly each mode responds to the pluck.'];
    case 'strike': return ['Strike',p.role,'The strike excites the authored modes of a pitched '+p.role+'.'];
    case 'excite': return ['Excitation','Free probe','Use the driving frequency directly, without a physical instrument or a string length.'];
    case 'partials': return ['Partials',p.modes.length+' ratios','Each ratio multiplies the driving frequency. Every partial has its own gain and decay.'];
    case 'decay': return ['Damping','× '+p.factor,'Multiply each incoming decay time by '+p.factor+'.'];
    case 'resonate': return ['Resonator',data.modes.length+' modes',data.length_mm
      ? 'At this length, modes with a node at the pluck point fall silent. The remaining gains share a fixed peak limit.'
      : 'Combine the excitation and the partials. Modes at or above 24 kHz are excluded.'];
    case 'sinusoids': {
      const steady = p.window === 2048;
      return [steady ? 'Steady tones' : 'Fast detail',steady ? '46 ms' : ui.detailLevel.value+'%',
        (steady
          ? 'Moving oscillators follow sustained pitch and stereo position. The resonator shapes their strength.'
          : 'Short 11.6 ms windows follow changes too fast for the steady tones.')+
        ' The graph stores '+p.rows.length.toLocaleString('en-US')+' overlapping frames.'];
    }
    case 'transients': return !p.events.length ? ['Attacks','None',
      'This graph has no separate bursts. Its other layers carry the start of the sound.'] : ['Attacks',ui.attackLevel.value+'%',
      p.events.length.toLocaleString('en-US')+' short bursts reproduce rapid changes such as impacts. Each burst lasts about 2.9 ms.'];
    case 'noise_bands': return ['Noise bands',ui.noiseLevel.value+'%',
      'A seeded generator creates texture across 48 frequency bands. The same graph gives the same noise on every play.'];
    case 'contour': return ['Dynamics','0.73 ms',
      'A shared loudness target every 32 samples preserves changes in level and keeps the channels balanced.'];
    case 'resynthesize': {
      const motion = source.graph.nodes.find(n => n.id === node.inputs.motion).params;
      return ['Sound out',motion.channels === 2 ? 'Stereo' : 'Mono',
        'The graph combines tones, fast detail, attacks and noise under one loudness contour. Its reference frequency is '+
        short(p.reference_hz)+' Hz. Select a layer to read its stored values.'];
    }
    case 'envelope': return ['Envelope',p.attack_ms+' ms','The attack ramps up over '+p.attack_ms+' ms. Each mode then fades at its own rate.'];
  }
}

function inspect(node) {
  selected = node.id;
  for (const button of ui.graph.querySelectorAll('.node')) button.setAttribute('aria-pressed',String(button.dataset.id === selected));
  const [name, value, explanation] = describe(node);
  ui.trace.textContent = name + ' · ' + value + ' — ' + explanation;
  inspectLayer(ui, source.graph, node, name);
}

// The modal subgraph feeds one output alongside five time-varying layers.
// Anchor the layers by their actual sockets so reordering the file is harmless.
function fittedLayout(node, end, vertical) {
  const socket = Object.keys(end.inputs).find(key => end.inputs[key] === node.id);
  const index = ['steady','detail','attacks','texture','motion'].indexOf(socket);
  if (index >= 0) return vertical ? [24, 346+index*76] : [10+index*19, 246];
  const upper = vertical ? {
    drive:[24,42], excite:[24,118], partials:[76,42], decay:[76,118],
    resonate:[50,194], envelope:[76,270], resynthesize:[76,498]
  } : {
    drive:[11,56], excite:[34,56], partials:[11,148], decay:[34,148],
    resonate:[57,102], envelope:[81,102], resynthesize:[48,376]
  };
  return upper[node.type];
}

function fittedEdge(parent, child, end, center, buttons, vertical, svg, width) {
  const [x,y] = center(parent), [a,b] = center(child);
  const from = buttons.get(parent), to = buttons.get(child);
  const right = x+from.offsetWidth/2, left = a-to.offsetWidth/2;
  const bottom = y+from.offsetHeight/2, top = b-to.offsetHeight/2;
  const mix = child === end.id;
  const branch = ['steady','detail','attacks','texture','motion'].findIndex(key => end.inputs[key] === parent);
  const arrow = (path, atX, atY, degrees) => {
    svg('path', {d:path, fill:'none', stroke:'#111','stroke-width':2.2});
    svg('path', {d:'M-7 -4 L0 0 L-7 4Z',
      transform:'translate('+atX+' '+atY+') rotate('+degrees+')'});
  };
  if (mix && parent === end.inputs.model && !vertical) {
    const gutter = width*.98, toX = a+to.offsetWidth/2+2;
    arrow('M'+right+' '+y+' H'+(gutter-10)+' Q'+gutter+' '+y+' '+gutter+' '+(y+10)+
      ' V'+(b-10)+' Q'+gutter+' '+b+' '+(gutter-10)+' '+b+' H'+toX, toX,b,180);
  } else if (vertical ? mix && parent !== end.inputs.model : !mix) {
    const port = mix ? b+(branch-2)*8 : b+(y-b)*.18;
    const mid = (right+left)/2;
    arrow('M'+right+' '+y+' C'+mid+' '+y+' '+mid+' '+port+' '+(left-2)+' '+port,left-2,port,0);
  } else {
    const port = mix && !vertical ? a+(x-a)*.14 : a+(x-a)*.16;
    const mid = (bottom+top)/2;
    arrow('M'+x+' '+bottom+' C'+x+' '+mid+' '+port+' '+mid+' '+port+' '+(top-2),port,top-2,90);
  }
}

function drawGraph() {
  const {nodes, outputs} = source.graph;
  const byId = new Map(nodes.map(n => [n.id,n]));
  const columns = new Map(), branches = new Map();
  function visit(id, depth, branch) {
    columns.set(id,depth);
    branches.set(id,branch);
    for (const [socket,parent] of Object.entries(byId.get(id).inputs || {})) {
      visit(parent,depth+1,socket === 'excitation' ? 0 : socket === 'modes' ? 1 : branch);
    }
  }
  visit(outputs.voice,0,0.5);
  const last = Math.max(...columns.values());
  const vertical = narrow.matches;
  const end = byId.get(outputs.voice);
  const native = end.type === 'resynthesize';
  const focus = ui.graph.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  ui.graph.classList.toggle('fitted', native);
  ui.graph.replaceChildren(ui.links);
  ui.links.replaceChildren();
  const height = native ? (vertical ? 695 : 433) : vertical ? (last+1)*92 : 265;
  ui.graph.style.height = height+'px';
  const buttons = new Map();
  for (const node of nodes) {
    const along = 13 + 74 * (1 - columns.get(node.id)/last);
    const across = 25 + 50 * branches.get(node.id);
    const button = document.createElement('button');
    button.className = 'node';
    const [x,y] = native ? fittedLayout(node,end,vertical)
      : [vertical ? across : along, height*(vertical ? along : across)/100];
    button.style.left = x+'%';
    button.style.top = y+'px';
    button.dataset.id = node.id;
    button.dataset.type = node.type;
    const [name,value] = describe(node);
    const detail = document.createElement('span');
    detail.textContent = value;
    button.append(name, detail);
    button.onclick = () => {
      inspect(node);
      if (native && vertical && ui.trace.getBoundingClientRect().bottom > innerHeight
          && ui.trace.getBoundingClientRect().bottom-button.getBoundingClientRect().top < innerHeight-16) {
        ui.trace.scrollIntoView({block:'nearest'});
      }
    };
    ui.graph.append(button);
    buttons.set(node.id, button);
  }
  inspect(byId.get(selected));
  if (focus) buttons.get(focus)?.focus({preventScroll:true});
  const origin = ui.graph.getBoundingClientRect();
  const center = id => {
    const rect = buttons.get(id).getBoundingClientRect();
    return [rect.left + rect.width/2 - origin.left,rect.top + rect.height/2 - origin.top];
  };
  const svg = (tag, attrs) => {
    const elem = document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attrs)) elem.setAttribute(key,value);
    ui.links.append(elem);
  };
  for (const node of nodes) {
    for (const parent of Object.values(node.inputs || {})) {
      if (native) {
        fittedEdge(parent, node.id, end, center, buttons, vertical, svg, origin.width);
        continue;
      }
      const [x,y] = center(parent), [a,b] = center(node.id);
      const horizontal = (x+a)/2, verticalMid = (y+b)/2;
      const bend = vertical ? [x,verticalMid,a,verticalMid] : [horizontal,y,horizontal,b];
      svg('path', {d:'M'+x+' '+y+'C'+bend.join(' ')+' '+a+' '+b,fill:'none',stroke:'#111','stroke-width':2.5});
      const angle = Math.atan2(vertical ? b-y : 1.5*(b-y), vertical ? 1.5*(a-x) : a-x);
      svg('path', {d:'M-5 -5 L4 0 L-5 5Z',transform:'translate('+horizontal+' '+verticalMid+') rotate('+angle*180/Math.PI+')'});
    }
  }
}

function plot() {
  const {modes, fundamental_hz: hz, attack_ms: attack} = data;
  const duration = 4/hz;
  ui.hz.textContent = short(hz)+' Hz';
  ui.count.textContent = modes.length + (modes.length === 1 ? ' mode' : ' modes');
  ui.duration.textContent = short(duration*1000)+' ms';
  ui.wave.setAttribute('aria-label', 'Four cycles of the simulated waveform after the attack');
  const points = [];
  for (let i=0;i<=1500;i++) {
    const t = attack/1000 + duration*i/1500;
    const value = modes.reduce((s,m) => s + m.gain*Math.sin(2*Math.PI*m.hz*t)*Math.pow(.001,t/m.t60_s),0);
    points.push((450*i/1500).toFixed(1)+','+(67.5-72*value*Math.min(1,t*1000/attack)).toFixed(2));
  }
  ui.wave.querySelector('polyline').setAttribute('points',points.join(' '));
  const upper = modes[modes.length-1].hz*1.05;
  ui.upper.textContent = short(upper)+' Hz';
  const peak = Math.max(...modes.map(m => m.gain));
  ui.spectrum.replaceChildren(...modes.map(m => {
    const bar = document.createElement('i');
    bar.style.left = (m.hz/upper*100)+'%';
    bar.style.width = Math.min(5,50/modes.length)+'%';
    bar.style.height = (m.gain/peak*100)+'%';
    bar.title = short(m.hz)+' Hz · '+short(m.gain)+' gain';
    return bar;
  }));
  ui.basis.textContent = source.basis + ' The waveform shows four cycles after attack. Spectrum heights are relative to the strongest mode. These plots show the modal response. Inspect a preview above to see how the sound changes over time.';
  document.querySelector('tbody').replaceChildren(...modes.map(m => {
    const row = document.createElement('tr');
    for (const n of [m.hz,m.gain,m.t60_s]) row.insertCell().textContent = short(n);
    return row;
  }));
}

function reset() {
  ui.input.value = hasGuitar() ? 'twin' : 'free';
  ui.reference.value = 440;
  ui.string.selectedIndex = 2;
  stops();
  ui.fret.value = '5';
  ui.length.value = 650;
  pickSource();
}

async function init() {
  catalog = await get('/api/v1/complexes?view=index');
  if (!hasGuitar()) ui.input.closest('label').hidden = true;
  const ordered = [...catalog.complexes].sort((a,b) => a.name.en.localeCompare(b.name.en, 'en'));
  ui.source.replaceChildren(...ordered.map(s => new Option(s.name.en, s.slug)));
  const strings = catalog.targets.filter(pos => !pos.target.fret);
  ui.string.replaceChildren(...strings.map((s,i) => new Option(String(i+1),s.target.playable)));
  ui.source.onchange = () => {location.hash = ui.source.value;};
  ui.input.onchange = changeInput;
  ui.string.onchange = () => {stops();refresh()};
  ui.fret.onchange = refresh;
  for (const el of [ui.reference,ui.frequency,ui.length]) el.oninput = refresh;
  ui.tuning.oninput = () => {ui.reference.value = ui.tuning.value;refresh()};
  ui.reset.onclick = reset;
  ui['graph-source'].onclick = () => download(source.slug+'.graph.json', graphForSaving());
  ui.export.onclick = () => {
    if (isTwin()) location.href = '/api/v1/bank?reference_hz='+ui.reference.valueAsNumber;
    else download(source.slug+'.response.json',{complex:source.slug,status:'simulated',
      provenance:source.graph.meta?.provenance,preview:previewSettings(source,data),...data});
  };
  // Some engines send resize before the media query flips orientation.
  // Measure the final box as well so buttons and connectors change together.
  let redraw;
  function scheduleGraph() {
    cancelAnimationFrame(redraw);
    redraw = requestAnimationFrame(() => {if (data && !ui.export.disabled) drawGraph();});
  }
  narrow.addEventListener('change', scheduleGraph);
  new ResizeObserver(scheduleGraph).observe(ui.graph);
  collection();
}
init().catch(fail);
