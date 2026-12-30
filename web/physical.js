// SPDX-License-Identifier: AGPL-3.0-only
// The lab studies one driven response. Live musical timing belongs to Nuit One.
const Physical = (() => {
  const url = '/api/v1/instruments';
  const hzRate = 48000, seconds = 3;
  let manifest, player, session, take, timer, frameRequest;
  const stopError = () => new DOMException('Cancelled', 'AbortError');
  function config() {
    if (!manifest) manifest = get(url).catch(error => {manifest = null; throw error;});
    return manifest;
  }
  function runtime() {
    return player ??= Promise.all([
      import('/instruments/player/perform.mjs'), import('/instruments/player/motion.mjs')
    ]).then(([voice,motion]) => ({...voice,...motion})).catch(error => {
      player = null;
      throw error;
    });
  }


  async function load(slug, signal) {
    const index = await config();
    const row = index.instruments.find(r => r.slug === slug);
    if (!row) throw Error('This model is unavailable in the current release.');
    const endpoint = url+'?slug='+encodeURIComponent(slug);
    const response = await fetch(endpoint, {signal,redirect:'error'});
    if (!response.ok) throw Error('Unable to open the instrument program.');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== row.bytes) throw Error('Incomplete instrument program.');
    if (crypto.subtle) {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      if (Array.from(hash,b => b.toString(16).padStart(2,'0')).join('') !== row.sha256) {
        throw Error('The model changed. Reload the lab for the latest version.');
      }
    }
    const program = JSON.parse(new TextDecoder().decode(bytes));
    const net = program.instrument;
    if (net.origin.commit !== row.assembly || net.origin.slug !== slug ||
        net.ports.length !== row.ports || net.systems.length !== row.elements) {
      throw Error('Model and assembly do not match.');
    }
    return {row, endpoint, net, program, index};
  }

  function startSolver() {
    return new Worker('/physical-worker.mjs',{type:'module'});
  }

  function solve(program, port, settings, signal, file = false, early = null) {
    return new Promise((resolve,reject) => {
      if (signal.aborted) throw stopError();
      // On entry the worker starts loading its modules in parallel with
      // the graph. A download or a gallery preview owns a separate worker.
      const primed = early && session?.program === program && session.prime;
      const worker = primed || startSolver();
      if (primed) session.prime = null;
      const done = (err,data) => {
        signal.removeEventListener('abort',cancel);
        worker.terminate();
        if (err) reject(err);
        else resolve(data);
      };
      const cancel = () => done(stopError());
      signal.addEventListener('abort',cancel,{once:true});
      worker.onerror = () => done(Error('The solver could not start. Reload the lab to try again.'));
      worker.onmessage = ({data}) => {
        if (data.prefix) early(data.prefix);
        else done(data.error ? Error(data.error) : null,data);
      };
      worker.postMessage({program,port,settings,file,early:Boolean(early)});
    });
  }

  function report(error) {
    ui.pError.textContent = error?.message || '';
    ui.pError.hidden = !error;
  }
  function halt() {
    cancelAnimationFrame(frameRequest);
    ui.pCycle.setAttribute('aria-pressed','false');
    ui.pCycle.textContent = 'Slow motion';
  }
  function cancelTake() {
    halt();
    clearTimeout(timer);
    take?.request.abort();
    take = null;
    session?.save?.abort();
    if (session) session.save = null;
    ui.pWav.textContent = 'Save 24-bit WAV';
    report();
  }
  function close() {
    cancelTake();
    session?.prime?.terminate();
    session?.load.abort();
    session = null;
    ui.physical.hidden = true;
  }

  function redraw() {
    if (!take || ui.physical.hidden) return;
    PhysicalPlots.draw(take,ui.pFrame.valueAsNumber,ui.pElement.selectedIndex);
  }

  function animate(duration, at, enabled) {
    halt();
    const current = take;
    const draw = () => {
      if (!current || take !== current || !enabled()) return;
      const now = at();
      ui.pFrame.value = Math.round(Math.min(duration,now)*current.settings.rate);
      redraw();
      if (now >= duration) halt();
      else frameRequest = requestAnimationFrame(draw);
    };
    frameRequest = requestAnimationFrame(draw);
  }

  function playing(audio, start, signal) {
    if (!take || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    animate(seconds,() => Math.max(0,audio.currentTime-start),() => !signal.aborted);
  }

  function slow() {
    const running = ui.pCycle.getAttribute('aria-pressed') === 'true';
    stopPreview();
    halt();
    if (running || !take) return;
    const start = performance.now();
    const frame = ui.pFrame.valueAsNumber, rate = take.settings.rate;
    const offset = frame >= seconds*rate-1 ? 0 : frame/rate;
    const speed = Math.min(0.1,2/take.voice.f0);
    animate(seconds,() => offset+(performance.now()-start)/1000*speed,() => true);
    ui.pCycle.setAttribute('aria-pressed','true');
    ui.pCycle.textContent = 'Freeze';
  }

  function render(current) {
    clearTimeout(timer);
    const {program,port,settings,request} = current;
    return current.job ??= solve(program,port,settings,request.signal,false,prefix => {
      if (current === take && !request.signal.aborted) {
        take.prefix = prefix;
        take.peak = prefix.reduce((m,x) => Math.max(m,Math.abs(x)),0);
        redraw();
      }
    }).then(result => {
      if (current === take) {
        Object.assign(take,result,{prefix:null});
        redraw();
      }
      return result;
    }).catch(error => {
      if (current === take && !request.signal.aborted) {
        current.job = null;
        report(error);
        ui.pPeak.textContent = 'Unavailable';
      }
      throw error;
    });
  }

  async function previewSound(row, signal) {
    if (session?.row?.slug === row.slug && take) {
      halt();
      return render(take);
    }
    const {program,row:meta} = await load(row.slug,signal);
    return solve(program,meta.start,{rate:hzRate,seconds,velocity:0.68},signal);
  }

  function response(settings) {
    const {row,port,index} = session;
    return {slug:row.slug, licence:'MIT', status:'simulated', graph_sha256:row.source,
      program_sha256:row.sha256, assembly:row.assembly, port, settings,
      drive_hz:take.voice.f0, compiler:index.compiler, revision:index.revision,
      source:ui.pCredits.href};
  }

  async function save() {
    if (session.save) {
      session.save.abort();
      session.save = null;
      ui.pWav.textContent = 'Save 24-bit WAV';
      return;
    }
    stopPreview(); halt();
    const save = new AbortController(), signal = save.signal;
    session.save = save;
    const {program,port,settings} = take;
    const rate = Number(ui.pRate.value);
    const file = {...settings,rate};
    ui.pWav.textContent = 'Cancel export';
    try {
      const {pcm} = await solve(program,port,file,signal,true);
      if (signal.aborted) return;
      const row = {...session.row,graph:{meta:{licence:'MIT'}}};
      const credit = graphCredits(row,response(file));
      new DataView(pcm.buffer).setUint32(4,pcm.byteLength-8+credit.size,true);
      download(row.slug+'.'+rate+'.wav',new Blob([pcm,credit],{type:'audio/wav'}));
    } catch (error) {
      if (!signal.aborted) report(error);
    } finally {
      if (session?.save === save) {
        session.save = null;
        ui.pWav.textContent = 'Save 24-bit WAV';
      }
    }
  }

  function chooseElement(preserve = false) {
    const index = ui.pElement.selectedIndex;
    const {voice} = take;
    const s = voice.net.systems[voice.ids[index]];
    ui.pLaw.textContent = s.law.replaceAll('-',' ')+' · '+session.row.action;
    ui.pPart.textContent = s.node.replaceAll('_',' ');
    ui.pPart.hidden = voice.ids.length > 1;
    ui.pElement.hidden = voice.ids.length <= 1;
    ui.pExplanation.textContent = 'The gold point marks the largest relative excursion along the element. '+
      'The pressure trace shows the rendered left channel. Partial levels use a logarithmic frequency scale.';
    if (ui.pValues.open) PhysicalNodes.measurements(take,index);
    redraw();
    session.follow(preserve === true);
  }

  function choosePort(reset) {
    const {net} = session;
    const position = Number(ui.pPort.value);
    session.port = position;
    if (reset) {
      ui.pTune.value = 0;
      ui.pForce.value = 68;
      ui.pFit.value = session.row.observations ? 100 : 0;
      ui.pFrame.value = 2400;
    }
    const model = net.systems[net.ports[position].sources[0]];
    session.base = model.hz;
    const min = model.hz/2, max = model.hz*2;
    ui.pHz.min = min;
    ui.pHz.max = max;
    ui.pLo.textContent = short(min)+' Hz';
    ui.pHi.textContent = short(max)+' Hz';
    const target = '?instrument='+session.row.slug+'&port='+position;
    ui.pPerform.href = 'https://nuit.one/practice/synesthesia'+target;
    ui.pInspect.href = 'https://app.yantra4d.com/projects'+target;
    update('port');
  }

  function update(mode) {
    stopPreview();
    const index = ui.pElement.selectedIndex;
    cancelTake();
    const {base,program,port,api,net} = session;
    const exact = mode === 'direct';
    if (exact && !ui.pHz.validity.valid) {
      session.follow(true);
      report(Error('Choose a frequency between '+ui.pLo.textContent+' and '+ui.pHi.textContent+'.'));
      for (const el of [ui.pPlay,ui.pWav,ui.pCycle,ui.pResponse,ui.pElement]) el.disabled = true;
      return;
    }
    for (const el of [ui.pPlay,ui.pWav,ui.pCycle,ui.pResponse,ui.pElement]) el.disabled = false;
    const cents = exact ? 1200*Math.log2(ui.pHz.valueAsNumber/base)
      : (mode === 'control' ? session.cents : ui.pTune.valueAsNumber);
    session.cents = Math.max(-1200,Math.min(1200,cents));
    if (exact) ui.pTune.value = session.cents;
    else ui.pHz.value = Math.min(+ui.pHz.max,Math.max(+ui.pHz.min,
      Number((base*2**(session.cents/1200)).toFixed(5))));
    ui.pOffset.value = (cents > 0 ? '+' : '')+Number(cents.toFixed(1))+' ¢';
    ui.pTune.setAttribute('aria-valuetext',short(base*2**(cents/1200))+' hertz');
    ui.pEffort.value = ui.pForce.value+' / 100';
    ui.pColour.value = ui.pFit.value+' / 100';
    for (const field of [ui.pForce,ui.pFit]) field.setAttribute('aria-valuetext',field.value+'%');
    const settings = {rate:hzRate,seconds,cents:session.cents,
      velocity:ui.pForce.valueAsNumber/100,calibration:ui.pFit.valueAsNumber/100};
    const voice = api.prepare(program,port,settings);
    const top = Math.max(0.000001,...voice.waves.map(w => w.peak));
    take = {settings,program,port,voice,top,api,observe:api.observer(voice),request:new AbortController()};
    ui.pElement.replaceChildren(...voice.ids.map(i => new Option(
      net.systems[i].node.replaceAll('_',' ')+' · '+net.systems[i].colour+' · #'+(i+1),i)));
    if (mode !== 'port' && index >= 0 && index < voice.ids.length) ui.pElement.selectedIndex = index;
    chooseElement(mode !== 'port');
    if (mode === 'port') render(take).catch(() => {});
    else timer = setTimeout(() => {if (take) render(take).catch(() => {});},125);
  }

  function bind() {
    // Keep the element directly under Play on compact displays. Reflow the
    // controls in reading order so Tab follows the same path as touch.
    const compact = matchMedia('(max-width:960px)');
    const setup = ui.pPlay.parentElement;
    const controls = [setup.querySelector('.drive'),ui.pError,ui.pFiles,setup.querySelector('.p-links')];
    function layout() {
      if (compact.matches) ui.pField.after(...controls);
      else setup.append(...controls);
    }
    compact.addEventListener('change',layout);
    layout();
    ui.pModel.onchange = () => {
      const path = new URL(location.href);
      path.searchParams.delete('port');
      path.searchParams.delete('node');
      history.replaceState(null,'',path);
      location.hash = ui.pModel.value;
    };
    ui.pPort.onchange = () => {
      const path = new URL(location.href);
      path.searchParams.set('port',ui.pPort.value);
      history.replaceState(null,'',path);
      choosePort(false);
    };
    ui.pHz.oninput = () => update('direct');
    ui.pTune.oninput = () => update('slide');
    ui.pForce.oninput = ui.pFit.oninput = () => update('control');
    ui.pElement.onchange = chooseElement;
    ui.pReset.onclick = () => choosePort(true);
    ui.pPlay.onclick = () => preview(ui.pPlay,session.compact);
    ui.pFrame.oninput = () => {halt(); stopPreview(); redraw();};
    ui.pCycle.onclick = slow;
    ui.pResponse.onclick = () => {
      if (!take) return;
      const {voice,settings} = take;
      const partials = voice.waves.map(({hz,peak,source,role}) => ({hz,peak,source,role}));
      const result = {...response(settings),controls:voice.port,partials,
        frame:ui.pFrame.valueAsNumber,element:voice.ids[ui.pElement.selectedIndex]};
      download(session.row.slug+'.response.json',result);
    };
    ui.pWav.onclick = save;
    ui.pValues.ontoggle = () => {
      if (ui.pValues.open && take) PhysicalNodes.measurements(take,ui.pElement.selectedIndex);
    };
    const resize = new ResizeObserver(() => {redraw(); PhysicalPlots.connections();});
    resize.observe(ui.pShape);
    resize.observe(ui.pNodes);
    document.addEventListener('visibilitychange',() => {if (document.hidden) halt();});
    window.addEventListener('pagehide',halt);
  }

  async function open(compact) {
    const loadRequest = new AbortController(), signal = loadRequest.signal;
    const prime = startSolver();
    session = {load:loadRequest,prime};
    prime.onerror = () => {
      if (session?.prime === prime) session.prime = null;
      prime.terminate();
    };
    const [model,links,api] = await Promise.all([
      load(compact.slug,signal),
      get(url+'?slug='+encodeURIComponent(compact.slug)+'&view=nodes',signal),
      runtime()
    ]);
    if (signal.aborted) return;
    const {row,net,index,endpoint} = model;
    const root = index.upstream+'/tree/'+index.revision;
    const follow = PhysicalNodes.setup(net,links,() => take?.voice.ids[ui.pElement.selectedIndex] ?? net.ports[row.start].sources[0],() => take?.voice);
    Object.assign(session,{...model,compact,api,follow});
    const position = new URLSearchParams(location.search).get('port') ?? '';
    ui.pModel.replaceChildren(...index.instruments.map(i => new Option(i.name.en,i.slug)));
    ui.pModel.value = row.slug;
    ui.pPort.replaceChildren(...net.ports.map((p,i) => new Option(p.label.en,i)));
    ui.pPort.value = /^\d+$/.test(position) && net.ports[Number(position)] ? Number(position) : row.start;
    ui.pCredits.href = ui.sourceLink.href = root+'/'+row.slug+'/docs';
    ui.pAssembly.href = 'https://github.com/madfam-org/solid-hyperobjects/tree/'+row.assembly+'/assemblies/'+row.slug;
    ui.pGraph.href = endpoint+'&view=graph';
    ui.pGraph.download = row.slug+'.sound.graph.json';
    ui.pProgram.href = endpoint;
    ui.pProgram.download = row.slug+'.program.json';
    ui.pFitControl.hidden = !row.observations;
    ui.tagline.textContent = row.ports+(row.ports === 1 ? ' position' : ' positions')+' · '+
      row.elements+(row.elements === 1 ? ' element' : ' elements')+' · Simulated';
    PhysicalNodes.evidence(row,root);
    status();
    ui.physical.hidden = false;
    choosePort(true);
  }
  return {bind,open,close,previewSound,playing,rate:hzRate};
})();
