// SPDX-License-Identifier: AGPL-3.0-only
// A page can change ports faster than WebKit can load the worker module.
// Keep one preview in flight and only the most recent request behind it.
// Each message still creates a fresh renderer, filters and seeded excitation.
function physicalSolver(start, reuse) {
  let worker, active, waiting;
  const cancelled = () => new DOMException('Cancelled','AbortError');

  function discard() {
    if (!worker) return;
    worker.onmessage = worker.onerror = null;
    worker.terminate();
    worker = null;
  }
  function finish(error,data) {
    const job = active;
    active = null;
    if (!reuse || error) discard();
    if (job) {
      job.signal.removeEventListener('abort',job.cancel);
      if (!job.signal.aborted) {
        if (error) job.reject(error);
        else job.resolve(data);
      }
    }
    pump();
  }
  function warm() {
    if (worker) return;
    const current = worker = start();
    current.onerror = event => {
      event.preventDefault();
      if (worker === current) finish(Error('The solver could not start. Reload the lab to try again.'));
    };
    current.onmessage = ({data}) => {
      if (worker !== current || !active) return;
      if (data.prefix) {
        if (!active.signal.aborted) active.early(data.prefix);
      } else finish(data.error ? Error(data.error) : null,data);
    };
  }
  function pump() {
    if (active || !waiting) return;
    active = waiting;
    waiting = null;
    try {
      warm();
      worker.postMessage(active.input);
    } catch (error) {
      finish(error);
    }
  }
  function submit(input,signal,early) {
    return new Promise((resolve,reject) => {
      if (signal.aborted) throw cancelled();
      const job = {input,signal,early,resolve,reject};
      job.cancel = () => {
        signal.removeEventListener('abort',job.cancel);
        if (waiting === job) waiting = null;
        // Let an interrupted preview drain. Ending the worker during module
        // loading can cancel the next position's module requests in WebKit.
        if (!reuse && active === job) {
          active = null;
          discard();
        }
        reject(cancelled());
      };
      waiting?.cancel();
      waiting = job;
      signal.addEventListener('abort',job.cancel,{once:true});
      pump();
    });
  }
  return {warm,submit,idle:() => worker && !active};
}

// Only a complete pair can override a stored hand path. A saved sweep
// can also be cleared explicitly in the offline file's fragment.
function handSweep(params, from, count, saved) {
  let sweep = saved;
  if (params.has('to') || params.has('sweep')) {
    if (['port','to','sweep'].some(key => params.getAll(key).length !== 1) ||
        params.get('port') !== String(from) ||
        !/^(0|[1-9][0-9]?)$/.test(params.get('to')) ||
        !/^[1-9][0-9]{2,3}$/.test(params.get('sweep'))) return null;
    sweep = {to:Number(params.get('to')),ms:Number(params.get('sweep'))};
  }
  const {to,ms} = sweep || {};
  return Number.isInteger(to) && to >= 0 && to < count && to !== from &&
    Number.isInteger(ms) && ms >= 100 && ms <= 2400 ? {to,ms} : null;
}

function pitchShift(params) {
  if (params.getAll('shift').length !== 1) return null;
  const value = params.get('shift');
  return /^-?(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,6})?$/.test(value) &&
    Math.abs(Number(value)) <= 1200 ? Number(value) : null;
}

// Keep the natural contact unspecified. Each position, and even the two heads
// in one tabla gesture, can have different points prescribed by the graph.
function hasContact(net,position) {
  const port = net.ports[position];
  if (!port) return false;
  const system = net.systems[port.sources[0]];
  return !port.controls.shake && (system.motion?.kind === 'wire' ||
    ['beam','kettle','open-film','metal-shell','loaded-skin','coupled-heads'].includes(system.law));
}

function techniques(net) {
  const pickup = net.origin.slug === 'electric-guitar' && net.response.gestures?.some(g => g.name === 'clean');
  const choices = pickup ? [['main','Direct pickup'],['clean','Clean amp']] : [['main','Natural']];
  if (net.family === 'bowed') choices.push(['pizzicato','Pizzicato']);
  if (net.actuator.kind === 'pluck' && net.systems.some(s => s.motion?.kind === 'wire')) {
    choices.push(['tasto','Sul tasto'],['nail','Fingernail']);
  }
  choices.push(net.actuator.sustain ? ['short','Short'] : ['mute','Muted']);
  if (net.actuator.sustain && net.response.gestures?.some(g => g.name === 'mute')) {
    choices.push(['mute','With mute']);
  }
  return choices;
}

function fixedContact(technique) {
  return technique === 'tasto' ? 52 : technique === 'nail' ? 88 : null;
}

// The requested point can be limited by the grip or set by a technique.
// A partial calibration can also fall below the player's confidence floor.
function appliedDrive(voice) {
  return {
    applied_contact:hasContact(voice.net,voice.index) ? voice.contact : null,
    fit_tag:voice.fit?.tag ?? null,fit_amount:voice.fit?.amount ?? 0,
    balanced:!!voice.balanced
  };
}

function drivePercent(params,key,low,high) {
  const raw = params.get(key);
  if (params.getAll(key).length !== 1 || !/^(0|[1-9][0-9]?|100)$/.test(raw)) return null;
  const value = Number(raw);
  return value >= low && value <= high ? value : null;
}

// Evaluate the player's own control points, independent of the selected WAV rate.
// Both endpoints are included. Cycles measure the drive before mixer phase offsets.
function handPathCSV({voice,api}) {
  const phrase = voice.c.phrase;
  if (!phrase?.field) return null;
  const {controlHz} = phrase.field;
  const rows = ['from_port,to_port,time_ms,distance_mm,travel_fraction,frequency_hz,period_ms,drive_cycles'];
  let cycles = 0, previous = 0;
  for (let i=0; i<phrase.rate.length; i++) {
    const hand = api.sweepAt(voice,i/controlHz);
    if (i) cycles += (previous+hand.hz)/(2*controlHz);
    // Round only the exported values. Derive the period from the printed
    // frequency so it stays reciprocal when a reader imports the CSV.
    const hz = Number(hand.hz.toFixed(7));
    rows.push([hand.from,hand.to,Number((1000*i/controlHz).toFixed(9)),
      Number(hand.distanceMm.toFixed(7)),Number(hand.progress.toFixed(10)),
      hz,Number((1000/hz).toFixed(12)),Number(cycles.toFixed(7))].join(','));
    previous = hand.hz;
  }
  return rows.join('\r\n')+'\r\n';
}

// The lab studies one driven response. Live musical timing belongs to Nuit One.
function createPhysicalLab(source) {
  const hzRate = 48000, seconds = 3;
  const airActions = new Set(['jet','lip','flue','single-reed','double-reed','breath','bellows']);
  let manifest, player, session, take, timer, frameRequest;
  const comparison = createTakeComparison(source.compare,() => take && {
    channels:take.channels,model:response(take.settings),
  },halt);
  const stopError = () => new DOMException('Cancelled', 'AbortError');
  function config() {
    return manifest ??= source.index().catch(error => {manifest = null; throw error;});
  }
  function runtime() {
    return player ??= source.runtime().catch(error => {player = null; throw error;});
  }

  async function load(slug, signal) {
    const index = await config();
    const row = index.instruments.find(r => r.slug === slug);
    if (!row) throw Error('This model is unavailable in the current release.');
    const bytes = await source.program(row,signal);
    if (signal.aborted) throw stopError();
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
    return {row, bytes, net, program, index};
  }

  const previewSolver = physicalSolver(source.worker,true);
  function solve(program, port, settings, signal, file = false, early = null) {
    // Gallery previews and downloads own a separate, cancellable worker.
    const solver = early ? previewSolver : physicalSolver(source.worker,false);
    return solver.submit({program,port,settings,file,early:Boolean(early)},signal,early);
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
    session?.offline?.abort();
    if (session) session.offline = null;
    ui.pOffline.textContent = 'Save offline lab';
    if (session) session.save = null;
    ui.pWav.textContent = 'Save 24-bit WAV';
    report();
  }
  function close() {
    comparison.clear();
    cancelTake();
    session?.links?.release?.();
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
    const speed = Math.min(0.1,2/instantHz());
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
        comparison.match();
      }
      return result;
    }).catch(error => {
      if (current === take && !request.signal.aborted) {
        current.job = null;
        comparison.pending('The model could not render. Try again with Play model.');
        report(error);
        ui.pPeak.textContent = 'Unavailable';
        if (current.spectrum) ui.pStrongest.textContent = 'Unavailable';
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

  function instantHz() {
    if (!take.settings.sweep) return take.voice.f0;
    return take.api.sweepAt(take.voice,ui.pFrame.valueAsNumber/hzRate).hz;
  }

  function response(settings) {
    const {row,port,index} = session;
    return {slug:row.slug, licence:'MIT', status:'simulated', graph_sha256:row.source,
      program_sha256:row.sha256, assembly:row.assembly, port, settings,
      drive_hz:take.voice.f0, ...appliedDrive(take.voice),
      compiler:index.compiler, revision:index.revision, player_revision:index.player_revision,
      source:ui.pCredits.href};
  }

  async function saveOffline() {
    if (session.offline) {
      session.offline.abort();
      session.offline = null;
      ui.pOffline.textContent = 'Save offline lab';
      return;
    }
    if (!take || !source.player) return;
    stopPreview();
    halt();
    report();
    const job = session.offline = new AbortController();
    const {row,port,cents} = session;
    const point = {port,cents,node:ui.pNode.value,element:take.voice.ids[ui.pElement.selectedIndex],
      frame:ui.pFrame.valueAsNumber,effort:ui.pForce.valueAsNumber,
      calibration:ui.pFit.valueAsNumber,rate:Number(ui.pRate.value),
      ...(session.contact != null ? {contact:session.contact} : {}),
      ...(session.hardness != null ? {hardness:session.hardness} : {}),
      ...(take.settings.stroke ? {stroke:take.settings.stroke} : {}),
      ...(take.settings.sweep ? {sweep:take.settings.sweep} : {}),
      ...(take.settings.airRiseMs ? {airRiseMs:take.settings.airRiseMs} : {}),
      ...(take.settings.technique === 'clean' ? {signal:'clean'} :
        take.settings.technique && take.settings.technique !== 'main' ? {technique:take.settings.technique} : {}),
      ...(take.settings.oscillatorMix != null ? {mix:ui.pMix.valueAsNumber} : {}),
      ...(take.settings.register === false ? {register:'main'} : {}),
      ...(take.spectrum ? {spectrum:true,windowMs:Number(ui.pWindow.value),
        probeHz:ui.pProbe.validity.valid && ui.pProbe.value ? ui.pProbe.valueAsNumber : null} : {}),
      ...(take.showEnvelope ? {envelope:true} : {})};
    ui.pOffline.textContent = 'Cancel download';
    try {
      const file = await source.player(row,point,job.signal,session.index.player_revision);
      if (!job.signal.aborted) download(row.slug+'.offline.html',file);
    } catch (error) {
      if (!job.signal.aborted) report(error);
    } finally {
      if (session?.offline === job) {
        session.offline = null;
        ui.pOffline.textContent = 'Save offline lab';
      }
    }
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
    const row = {...session.row,graph:{meta:{licence:'MIT'}}};
    const metadata = response(file);
    ui.pWav.textContent = 'Cancel export';
    try {
      const {pcm} = await solve(program,port,file,signal,true);
      if (signal.aborted) return;
      const credit = graphCredits(row,metadata);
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

  function signalView() {
    const wide = take.showEnvelope;
    const measured = take.spectrum;
    ui.pMeter.hidden = ui.pBins.hidden = !measured;
    ui.pSpectrum.setAttribute('aria-expanded',String(measured));
    ui.pSpectrum.textContent = measured ? 'Show partials' : 'Show spectrum';
    ui.pBandTitle.textContent = measured ? 'Output spectrum' : 'Partial levels';
    ui.pBands.setAttribute('aria-label',measured ? 'Left channel amplitude by frequency'
      : 'Strength of each modelled partial by frequency');
    ui.pSignal.textContent = wide ? 'Level envelope' : 'Pressure wave';
    ui.pWave.setAttribute('aria-label',wide ? 'Left channel RMS over the complete gesture' : 'Left channel pressure over time');
    ui.pEnvelope.textContent = wide ? 'Show cycles' : 'Show envelope';
    ui.pMark.hidden = true;
    ui.pExplanation.textContent = measured
      ? 'The spectrum uses the rendered left channel. Move the time slider to follow the sound. The strongest peak can differ from the drive frequency.'
      : wide
      ? 'The envelope shows the level of the left channel in 5 ms steps. Jump to the first step at 90% of its peak, then switch to cycles at that instant.'
      : 'The gold point marks the largest relative excursion along the element. The pressure trace shows the rendered left channel. Partial levels use a logarithmic frequency scale.';
  }

  function chooseElement(preserve = false) {
    const index = ui.pElement.selectedIndex;
    const {voice} = take;
    const s = voice.net.systems[voice.ids[index]];
    ui.pLaw.textContent = [...new Set([s.law,session.row.action])].join(' · ').replaceAll('-',' ');
    ui.pPart.textContent = s.node.replaceAll('_',' ');
    ui.pPart.hidden = voice.ids.length > 1;
    ui.pElement.hidden = voice.ids.length <= 1;
    signalView();
    if (ui.pValues.open) PhysicalNodes.measurements(take,index);
    redraw();
    session.follow(preserve === true);
  }

  function choosePort(reset,saved) {
    const {net} = session;
    const position = Number(ui.pPort.value);
    if (session.port!==position) comparison.clear();
    session.port = position;
    ui.pSignalControl.hidden = session.choices.length < 2;
    ui.pContactControl.hidden = !hasContact(net,position);
    if (ui.pSignalControl.hidden) ui.pPath.value = 'main';
    if (reset || ui.pContactControl.hidden) {
      const value = saved?.contact;
      session.contact = !ui.pContactControl.hidden && Number.isInteger(value) && value >= 2 && value <= 98
        ? value : null;
    }
    if (!ui.pSweepControl.hidden) {
      const end = reset ? saved?.sweep?.to : ui.pEnd.value;
      ui.pEnd.replaceChildren(new Option('Fixed pitch',''),...net.ports.map((p,i) => {
        const option = new Option(p.label.en+' · '+short(net.systems[p.sources[0]].hz)+' Hz',i);
        option.disabled = position === i;
        return option;
      }));
      ui.pEnd.value = end != null && String(end) !== String(position) ? String(end) : '';
      if (reset) ui.pSweep.value = saved?.sweep?.ms ?? 1000;
    }
    if (reset) {
      ui.pStroke.value = !ui.pCourse.hidden && ['forward','reverse'].includes(saved?.stroke) ? saved.stroke : 'together';
      const technique = saved?.signal === 'clean' ? 'clean' : saved?.technique;
      ui.pPath.value = !ui.pSignalControl.hidden && session.choices.some(([value]) => value === technique)
        ? technique : 'main';
      ui.pMix.value = !ui.pMixControl.hidden && Number.isInteger(saved?.mix) &&
        saved.mix >= 0 && saved.mix <= 100 ? saved.mix : 50;
      ui.pRank.value = !ui.pRankControl.hidden && saved?.register === 'main' ? 'main' : 'both';
      session.envelope = saved?.envelope === true;
      session.spectrum = saved?.spectrum === true;
      ui.pWindow.value = [32,96,320].includes(saved?.windowMs) ? saved.windowMs : 96;
      ui.pProbe.value = Number.isFinite(saved?.probeHz) && saved.probeHz>=20 && saved.probeHz<=20000 ? saved.probeHz : '';
      ui.pTune.value = saved?.cents ?? 0;
      ui.pForce.value = saved?.effort ?? 68;
      session.hardness = !ui.pHardControl.hidden && Number.isInteger(saved?.hardness) &&
        saved.hardness >= 0 && saved.hardness <= 100 ? saved.hardness : null;
      ui.pAir.value = !ui.pAirControl.hidden && Number.isInteger(saved?.airRiseMs)
        ? saved.airRiseMs : 0;
      ui.pFit.value = session.row.observations ? (saved?.calibration ?? 100) : 0;
      // A slow supply is nearly still at 50 ms. Open incoming wind links
      // at full drive. A saved cursor always wins, even on the first sample.
      ui.pFrame.value = saved?.frame ?? (saved?.sweep
        ? Math.round(saved.sweep.ms*hzRate/2000)
        : Math.max(2400,Math.round(ui.pAir.valueAsNumber*hzRate/1000)));
      if (saved && [48000,96000,192000].includes(saved.rate)) ui.pRate.value = saved.rate;
    }
    const model = net.systems[net.ports[position].sources[0]];
    session.base = model.hz;
    const min = model.hz/2, max = model.hz*2;
    ui.pHz.min = min;
    ui.pHz.max = max;
    ui.pLo.textContent = short(min)+' Hz';
    ui.pHi.textContent = short(max)+' Hz';
    // Retain a direct fractional tuning across positions, but follow the
    // new source in the graph even if its element index has not changed.
    update('port',reset ? saved : {cents:session.cents});
    rememberDrive();
  }

  function motionPath() {
    return !ui.pSweepControl.hidden && ui.pEnd.value !== ''
      ? {to:Number(ui.pEnd.value),ms:ui.pSweep.valueAsNumber} : null;
  }

  function shift() {
    return Number(session.cents.toFixed(6));
  }

  function articulation() {
    const name = ui.pPath.value;
    const fixed = fixedContact(name);
    return {technique:name === 'main' || name === 'clean' ? null : name,
      contact:fixed ?? session.contact};
  }

  function rememberDrive() {
    const sweep = motionPath();
    const {technique,contact} = articulation();
    // A saved model may start on clean amp or main reeds alone. Preserve
    // an explicit override when switching back to the original setting.
    PhysicalSelection.update({
      ...(sweep ? {port:session.port} : {}),
      shift:shift() || (session.savedShift ? 0 : null),
      to:sweep?.to ?? null,
      sweep:sweep?.ms ?? (session.savedSweep ? 0 : null),
      air:ui.pAir.valueAsNumber || (session.savedAir ? 0 : null),
      signal:ui.pPath.value === 'clean' ? 'clean' : session.savedClean ? 'main' : null,
      effort:ui.pForce.value,
      hardness:session.hardness ?? (session.savedHardness ? 'default' : null),
      fit:!ui.pFitControl.hidden && (ui.pFit.value !== '100' || session.savedFit) ? ui.pFit.value : null,
      contact:contact ?? (session.savedContact ? 'default' : null),
      technique:technique ?? (session.savedTechnique ? 'main' : null),
      stroke:ui.pStroke.value === 'together' ? (session.savedStroke ? 'together' : null) : ui.pStroke.value,
      mix:ui.pMixControl.hidden ? null : ui.pMix.value,
      register:ui.pRank.value === 'main' ? 'main' : session.savedSingle ? 'both' : null,
    });
  }

  function syncDrive() {
    const {row,port} = session;
    const ms = ui.pAirControl.hidden ? 0 : ui.pAir.valueAsNumber;
    const sweep = motionPath();
    ui.pSweep.disabled = ui.pDuration.disabled = !sweep;
    ui.pDuration.value = sweep ? String(sweep.ms) : '';
    ui.pTrajectory.hidden = ui.pPathView.hidden = ui.pInspectEnd.hidden = !sweep;
    ui.pFrequencyLabel.textContent = sweep ? 'Start frequency' : 'Drive frequency';
    if (sweep) {
      const {ports,systems} = session.net;
      const gap = i => ports[i].controls.distance_mm;
      const end = systems[ports[sweep.to].sources[0]].hz*2**(session.cents/1200);
      ui.pSweep.setAttribute('aria-valuetext',sweep.ms+' milliseconds');
      ui.pTravelHelp.textContent = gap(port).toFixed(2)+' to '+gap(sweep.to).toFixed(2)+
        ' mm from the rod. Holds at '+short(end)+' Hz.';
      ui.pFar.textContent = short(gap(0))+' mm';
      ui.pNear.textContent = short(gap(ports.length-1))+' mm';
      ui.pInspectEnd.href = 'https://app.yantra4d.com/projects?instrument=theremin&port='+sweep.to+
        '&effort='+ui.pForce.value+(ui.pPath.value === 'short' ? '&technique=short' : '')+(shift() ? '&shift='+shift() : '');
    } else {
      ui.pSweep.removeAttribute('aria-valuetext');
      ui.pTravelHelp.textContent = 'Choose an end position to move the hand along the pitch field.';
      ui.pInspectEnd.removeAttribute('href');
    }
    const {technique,contact} = articulation();
    const query = (ms ? '&air='+ms : '')+
      (ui.pPath.value === 'clean' ? '&signal=clean' : '')+
      '&effort='+ui.pForce.value+
      (session.hardness != null ? '&hardness='+session.hardness : '')+
      (!ui.pFitControl.hidden && ui.pFit.value !== '100' ? '&fit='+ui.pFit.value : '')+
      (technique ? '&technique='+technique : '')+
      (ui.pStroke.value !== 'together' ? '&stroke='+ui.pStroke.value : '')+
      (contact != null ? '&contact='+contact : '')+
      (ui.pRank.value === 'main' ? '&register=main' : '')+
      (ui.pMixControl.hidden ? '' : '&mix='+ui.pMix.value)+
      (sweep ? '&to='+sweep.to+'&sweep='+sweep.ms : '')+
      (shift() ? '&shift='+shift() : '');
    ui.pInspect.href = 'https://app.yantra4d.com/projects?instrument='+row.slug+'&port='+port+query;
    if (!ui.pMixControl.hidden) {
      const mix = ui.pMix.valueAsNumber;
      ui.pBalance.value = mix === 0 ? 'Saw only' : mix === 100 ? 'Pulse only' : mix+'% pulse';
      ui.pMix.setAttribute('aria-valuetext',mix+'% pulse, '+(100-mix)+'% saw');
      for (const button of ui.pMixSteps.children) {
        button.setAttribute('aria-pressed',String(button.value === ui.pMix.value));
      }
    }
    if (!ui.pEffortSteps.hidden) {
      for (const button of [ui.pLight,ui.pFirm]) {
        button.setAttribute('aria-pressed',String(button.value === ui.pForce.value));
      }
    }
    ui.pAirTime.value = ms+' ms';
    ui.pAir.setAttribute('aria-valuetext',ms ? ms+' milliseconds' : 'Immediate');
    if (ui.pExample) {
      const trial = row.comparison?.alternate?.rise_ms;
      const chosen = ms === trial ? 0 : trial;
      ui.pExample.textContent = chosen ? 'Set air rise to '+chosen+' ms' : 'Use immediate air';
      ui.pExample.onclick = () => {
        ui.pAir.value = chosen;
        update('control');
        rememberDrive();
        ui.pAir.focus();
      };
    }
    ui.pPerform.href = 'https://nuit.one/practice/synesthesia?instrument='+row.slug+'&port='+port+query;
    if (ui.pOnline) ui.pOnline.href = 'https://vibes-lab.madfam.io/?port='+port+query+'#'+row.slug;
    return ms;
  }

  function update(mode,saved) {
    stopPreview();
    const index = ui.pElement.selectedIndex;
    cancelTake();
    const {base,program,port,api,net} = session;
    const exact = mode === 'direct';
    ui.pSpectrum.disabled = exact && !ui.pHz.validity.valid;
    comparison.pending(ui.pSpectrum.disabled ? 'Choose a valid drive frequency to compare.' : undefined);
    if (ui.pSpectrum.disabled) {
      ui.pBins.hidden = ui.pBins.disabled = ui.pMeter.hidden = true;
      ui.pSpectrum.setAttribute('aria-expanded','false');
      session.follow(true);
      report(Error('Choose a frequency between '+ui.pLo.textContent+' and '+ui.pHi.textContent+'.'));
      for (const el of [ui.pPlay,ui.pWav,ui.pCycle,ui.pResponse,ui.pTrajectory,ui.pElement,ui.pOffline,ui.pEnvelope,ui.pMark]) el.disabled = true;
      return;
    }
    for (const el of [ui.pPlay,ui.pWav,ui.pCycle,ui.pResponse,ui.pTrajectory,ui.pElement,ui.pOffline,ui.pEnvelope,ui.pMark]) el.disabled = false;
    const cents = Number.isFinite(saved?.cents) ? saved.cents : exact ? 1200*Math.log2(ui.pHz.valueAsNumber/base)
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
    const airRiseMs = syncDrive();
    const sweep = motionPath();
    const settings = {rate:hzRate,seconds,cents:session.cents,...(airRiseMs ? {airRiseMs} : {}),
      ...(sweep ? {sweep} : {}),
      ...(session.hardness != null ? {hardness:session.hardness/100} : {}),
      ...(session.contact != null && fixedContact(ui.pPath.value) == null ? {contact:session.contact/100} : {}),
      ...(!ui.pSignalControl.hidden ? {technique:ui.pPath.value} : {}),
      ...(ui.pStroke.value === 'together' ? {} : {stroke:ui.pStroke.value}),
      ...(!ui.pMixControl.hidden ? {oscillatorMix:ui.pMix.valueAsNumber/100} : {}),
      ...(!ui.pRankControl.hidden ? {register:ui.pRank.value !== 'main'} : {}),
      velocity:ui.pForce.valueAsNumber/100,calibration:ui.pFit.valueAsNumber/100};
    const voice = api.prepare(program,port,settings);
    // The player resolves a natural drum stroke to the event of this
    // position. Explicit modifiers still require their own evidence.
    const path = voice.c.technique === 'main' ? voice.tag : voice.c.technique;
    const study = [port,path,ui.pMix.value].join('/');
    if (study !== session.study) {
      PhysicalNodes.positionEvidence(session.row,net,port,path);
      session.study = study;
    }
    ui.pSignalHelp.hidden = voice.c.technique !== 'clean' || !!voice.fit;
    ui.pResponseNote.hidden = !voice.balanced;
    if (!ui.pHardControl.hidden) {
      ui.pHard.value = Math.round(voice.c.hardness*100);
      ui.pHardValue.value = ui.pHard.value+'%';
      ui.pHard.setAttribute('aria-valuetext',ui.pHardValue.value+(session.hardness == null ? ', default' : ''));
      ui.pNaturalHard.disabled = session.hardness == null;
    }
    if (!ui.pContactControl.hidden) {
      const {contact} = articulation();
      ui.pContact.value = contact ?? Math.round(voice.contact*100);
      ui.pContact.disabled = fixedContact(ui.pPath.value) != null;
      if (!ui.pCourse.hidden) {
        ui.pArrivals.value = voice.ids.length === 1 ? 'One string here' : voice.crossings
          ? 'String arrivals · '+voice.crossings.map(hit => Number((hit.seconds*1000).toFixed(3))).join(' · ')+' ms'
          : voice.ids.length+' strings at once';
      }
      ui.pNatural.disabled = contact == null;
      ui.pContactLabel.textContent = voice.kind === 'wire' ? 'String contact' : 'Strike point';
      const applied = Number((voice.contact*100).toFixed(2));
      const limited = contact != null && contact !== applied;
      ui.pPoint.value = contact == null ? 'Model' : limited ? contact+'% requested' : contact+'%';
      ui.pContact.setAttribute('aria-valuetext',contact == null
        ? 'Model position, '+applied+'%' : limited ? contact+'% requested, '+applied+'% applied' : contact+'%');
    }
    ui.pTakeTarget.textContent = [session.row.name.en,net.ports[port].label.en,short(voice.f0)+' Hz',
      sweep ? 'to '+net.ports[sweep.to].label.en+' in '+sweep.ms+' ms' : '',
      ui.pForce.value+'% effort',ui.pSignalControl.hidden ? '' : ui.pPath.selectedOptions[0].text,
      ui.pMixControl.hidden ? '' : ui.pBalance.value,ui.pRankControl.hidden ? '' : ui.pRank.selectedOptions[0].text].filter(Boolean).join(' · ');
    const top = Math.max(0.000001,...voice.waves.map(w => w.peak));
    take = {settings,program,port,voice,top,api,showEnvelope:session.envelope,spectrum:session.spectrum,
      observe:api.observer(voice),request:new AbortController()};
    ui.pElement.replaceChildren(...voice.ids.map(i => new Option(
      net.systems[i].node.replaceAll('_',' ')+' · '+net.systems[i].colour+' · #'+(i+1),i)));
    if (mode !== 'port' && index >= 0 && index < voice.ids.length) ui.pElement.selectedIndex = index;
    if (voice.ids.includes(saved?.element)) ui.pElement.value = saved.element;
    chooseElement(mode !== 'port');
    // Coalesce changes during a solve. Play always requests the latest port.
    if (mode === 'port' && previewSolver.idle()) render(take).catch(() => {});
    else timer = setTimeout(() => {if (take) render(take).catch(() => {});},125);
  }

  function bind() {
    comparison.bind();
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
    ui.pModel.onchange = () => PhysicalSelection.open(ui.pModel.value);
    ui.pPort.onchange = () => {
      PhysicalSelection.update({port:ui.pPort.value});
      choosePort(false);
    };
    ui.pCompared.onchange = () => {
      if (ui.pCompared.value === '') return;
      ui.pPort.value = ui.pCompared.value;
      ui.pPort.onchange();
    };
    // Move through tested positions without reopening a long native menu.
    function stepComparison(back) {
      const options = [...ui.pCompared.options].filter(option => !option.disabled);
      if (!options.length) return;
      if (back) options.reverse();
      const next = options.find(({value}) => back ? Number(value) < session.port : Number(value) > session.port);
      ui.pCompared.value = (next ?? options[0]).value;
      ui.pCompared.onchange();
    }
    ui.pBackTest.onclick = () => stepComparison(true);
    ui.pNextTest.onclick = () => stepComparison(false);
    ui.pHz.oninput = () => update('direct');
    ui.pHz.onchange = ui.pTune.onchange = () => {
      if (take) rememberDrive();
    };
    ui.pTune.oninput = () => update('slide');
    ui.pEnd.onchange = () => {
      if (motionPath()) ui.pFrame.value = Math.round(ui.pSweep.valueAsNumber*hzRate/2000);
      update('control');
      rememberDrive();
    };
    ui.pSweep.oninput = () => update('control');
    const exactDuration = (commit) => {
      if (ui.pDuration.disabled) return;
      const value = ui.pDuration.valueAsNumber;
      if (!commit && (!Number.isFinite(value) || !ui.pDuration.validity.valid)) return;
      // The range enforces the same 100–2400 ms bounds as the player.
      if (Number.isFinite(value)) ui.pSweep.value = Math.round(value);
      if (commit) ui.pDuration.value = ui.pSweep.value;
      if (motionPath()?.ms !== take?.settings?.sweep?.ms) update('control');
      rememberDrive();
    };
    ui.pDuration.oninput = () => exactDuration(false);
    ui.pDuration.onblur = () => exactDuration(true);
    ui.pDuration.onkeydown = event => { if (event.key === 'Enter') ui.pDuration.blur(); };
    ui.pSweep.onchange = ui.pHard.onchange = ui.pAir.onchange = ui.pForce.onchange = ui.pFit.onchange =
      ui.pContact.onchange = rememberDrive;
    ui.pContact.oninput = () => {
      session.contact = ui.pContact.valueAsNumber;
      update('control');
    };
    ui.pNatural.onclick = () => {
      session.contact = null;
      if (fixedContact(ui.pPath.value) != null) ui.pPath.value = 'main';
      update('control');
      rememberDrive();
      ui.pContact.focus();
    };
    ui.pMix.oninput = () => update('control');
    ui.pMix.onchange = rememberDrive;
    for (const button of ui.pMixSteps.children) {
      button.onclick = () => {
        ui.pMix.value = button.value;
        ui.pMix.oninput();
        rememberDrive();
      };
    }
    ui.pStroke.onchange = ui.pRank.onchange = ui.pPath.onchange = () => {
      update('control');
      rememberDrive();
    };
    for (const button of [ui.pLight,ui.pFirm]) {
      button.onclick = () => {
        ui.pForce.value = button.value;
        update('control');
        rememberDrive();
      };
    }
    ui.pHard.oninput = () => {
      session.hardness = ui.pHard.valueAsNumber;
      update('control');
    };
    ui.pNaturalHard.onclick = () => {
      session.hardness = null;
      update('control');
      rememberDrive();
      ui.pHard.focus();
    };
    ui.pAir.oninput = ui.pForce.oninput = ui.pFit.oninput = () => update('control');
    ui.pElement.onchange = chooseElement;
    ui.pReset.onclick = () => choosePort(true);
    ui.pPlay.onclick = () => preview(ui.pPlay,session.compact);
    ui.pFrame.oninput = () => {halt(); stopPreview(); redraw();};
    ui.pCycle.onclick = slow;
    ui.pEnvelope.onclick = () => {
      if (!take) return;
      session.envelope = take.showEnvelope = !take.showEnvelope;
      signalView();
      redraw();
    };
    ui.pMark.onclick = () => {
      if (take?.envelope?.mark == null) return;
      halt();
      stopPreview();
      ui.pFrame.value = take.envelope.mark;
      redraw();
      ui.pFrame.focus();
    };
    ui.pSpectrum.onclick = () => {
      if (!take) return;
      session.spectrum = take.spectrum = !take.spectrum;
      signalView();
      redraw();
    };
    ui.pWindow.onchange = redraw;
    ui.pProbe.oninput = redraw;
    ui.pFindPeak.onclick = () => {
      const peak = take?.slice?.peak;
      const auto = ui.pProbe.validity.valid && ui.pProbe.value === '';
      ui.pProbe.value = auto && peak ? Number(peak.hz.toFixed(5)) : '';
      redraw();
    };
    ui.pAtDrive.onclick = () => {
      if (!take) return;
      ui.pProbe.value = Number(instantHz().toFixed(5));
      redraw();
    };
    ui.pBands.onclick = event => {
      if (!take?.spectrum || !take.channels) return;
      const box = ui.pBands.getBoundingClientRect();
      const part = Math.max(0,Math.min(1,(event.clientX-box.left-36)/(box.width-41)));
      const {low,high} = PhysicalSpectrum;
      ui.pProbe.value = Number((low*(high/low)**part).toFixed(2));
      redraw();
    };
    ui.pBins.onclick = () => {
      if (!take?.spectrum || !take.slice) return;
      const name = [session.row.slug,session.port,take.slice.frame,take.slice.ms+'ms'].join('-');
      download(name+'.spectrum.csv',new Blob([PhysicalSpectrum.csv(take.slice)],{type:'text/csv;charset=utf-8'}));
    };
    ui.pTrajectory.onclick = () => {
      const path = take?.settings.sweep;
      if (!path) return;
      const name = [session.row.slug,session.port,path.to,path.ms+'ms'].join('-');
      download(name+'.path.csv',new Blob([handPathCSV(take)],{type:'text/csv;charset=utf-8'}));
    };
    ui.pResponse.onclick = () => {
      if (!take) return;
      const {voice,settings} = take;
      const instant = take.observe(ui.pFrame.valueAsNumber/hzRate);
      const hand = instant.sweep;
      const partials = PhysicalPlots.partials(take,instant);
      const result = {...response(settings),controls:voice.port,partials,...(hand ? {hand} : {}),
        ...(voice.crossings ? {crossings:voice.crossings} : {}),
        frame:ui.pFrame.valueAsNumber,element:voice.ids[ui.pElement.selectedIndex],
        ...(take.spectrum && take.slice ? {spectrum:PhysicalSpectrum.summary(take.slice,take.probe)} : {}),
        ...(take.showEnvelope ? {view:'envelope',rms_ms:5,channel:'left'} : {})};
      download(session.row.slug+'.response.json',result);
    };
    ui.pWav.onclick = save;
    ui.pOffline.hidden = !source.player;
    ui.pOffline.onclick = saveOffline;
    ui.pValues.ontoggle = () => {
      if (ui.pValues.open && take) PhysicalNodes.measurements(take,ui.pElement.selectedIndex);
    };
    const resize = new ResizeObserver(() => {redraw(); PhysicalPlots.connections();});
    resize.observe(ui.pShape);
    resize.observe(ui.pNodes);
    document.addEventListener('visibilitychange',() => {if (document.hidden) halt();});
    window.addEventListener('pagehide',halt);
  }

  async function open(compact,saved,embedded = saved) {
    const loadRequest = new AbortController(), signal = loadRequest.signal;
    session = {load:loadRequest};
    previewSolver.warm();
    const [model,wiring,api] = await Promise.all([
      load(compact.slug,signal),
      source.nodes(compact.slug,signal),
      runtime()
    ]);
    if (signal.aborted) return;
    const {row,net,index,bytes} = model;
    const links = await source.files(row,bytes,signal);
    if (signal.aborted) {
      links.release?.();
      return;
    }
    session.links = links;
    const root = index.upstream+'/tree/'+index.revision;
    const follow = PhysicalNodes.setup(net,wiring,() => take?.voice.ids[ui.pElement.selectedIndex] ?? net.ports[row.start].sources[0],() => take?.voice,embedded?.node);
    Object.assign(session,{...model,compact,api,follow});
    const params = PhysicalSelection.read();
    const unique = key => params.getAll(key).length === 1 ? params.get(key) : null;
    const position = unique('port') ?? '';
    ui.pModel.replaceChildren(...index.instruments.map(i => new Option(i.name.en,i.slug)));
    ui.pModel.value = row.slug;
    ui.pModel.disabled = index.instruments.length === 1;
    ui.pPort.replaceChildren(...net.ports.map((p,i) => new Option(p.label.en,i)));
    ui.pPort.value = /^\d+$/.test(position) && net.ports[Number(position)] ? Number(position) : row.start;
    ui.pCredits.href = ui.sourceLink.href = root+'/'+row.slug+'/docs';
    ui.pAssembly.href = 'https://github.com/madfam-org/solid-hyperobjects/tree/'+row.assembly+'/assemblies/'+row.slug;
    ui.pGraph.href = links.graph;
    ui.pGraph.download = row.slug+'.sound.graph.json';
    ui.pProgram.href = links.program;
    ui.pProgram.download = row.slug+'.program.json';
    ui.pFitControl.hidden = !row.observations;
    ui.pAirControl.hidden = !airActions.has(row.action);
    const curves = net.response?.gestures ?? [];
    const levels = curves.find(g => g.name === 'main')?.touch;
    ui.pEffortSteps.hidden = levels?.length !== 2;
    if (!ui.pEffortSteps.hidden) {
      [ui.pLight,ui.pFirm].forEach((button,i) => {
        button.value = Math.round(levels[i]*100);
        button.textContent = button.value+'%';
        button.setAttribute('aria-label',button.textContent+' effort');
        button.title = i ? 'Firmer recorded effort' : 'Lighter recorded effort';
      });
    }
    ui.pSweepControl.hidden = row.slug !== 'theremin' || net.ports.length !== 61 ||
      !net.ports.every(p => net.systems[p.sources[0]]?.law === 'heterodyne' && p.controls.distance_mm > 0);
    ui.pPositionLabel.textContent = ui.pSweepControl.hidden ? 'Playing position' : 'Start position';
    // Only apply the saved point at its own position. At other positions
    // keep explicit resets so revisiting that point will not undo them.
    session.savedSweep = !ui.pSweepControl.hidden && !!embedded?.sweep;
    session.savedShift = !!embedded?.cents;
    session.savedAir = !!embedded?.airRiseMs;
    session.savedFit = embedded?.calibration != null && embedded.calibration !== 100;
    session.savedContact = embedded?.contact != null;
    session.savedHardness = embedded?.hardness != null;
    ui.pHardControl.hidden = net.family === 'electronic';
    const hardness = drivePercent(params,'hardness',0,100);
    const cents = pitchShift(params);
    const effort = drivePercent(params,'effort',1,100);
    const fit = drivePercent(params,'fit',0,100);
    const contact = drivePercent(params,'contact',2,98);
    saved = {...saved,
      ...(cents != null ? {cents} : {}),
      ...(effort != null ? {effort} : {}),
      ...(fit != null ? {calibration:fit} : {}),
      ...(hardness != null || unique('hardness') === 'default' ? {hardness} : {}),
      ...(contact != null || unique('contact') === 'default' ? {contact} : {})};
    if (!ui.pSweepControl.hidden) {
      const sweep = handSweep(params,Number(ui.pPort.value),net.ports.length,saved?.sweep);
      saved.sweep = sweep;
    }
    ui.pMixControl.hidden = row.slug !== 'synthesizer';
    ui.pRankControl.hidden = row.slug !== 'reed-organ' ||
      !net.systems.some(s => s.colour === 'low' && s.law === 'free-reed');
    session.savedSingle = !ui.pRankControl.hidden && embedded?.register === 'main';
    const rank = unique('register');
    if (!ui.pRankControl.hidden && (rank === 'main' || rank === 'both')) saved = {...saved,register:rank};
    session.choices = techniques(net);
    ui.pPath.replaceChildren(...session.choices.map(([value,label]) => new Option(label,value)));
    ui.pPathLabel.textContent = row.slug === 'electric-guitar' ? 'Pluck and signal' : 'Technique';
    const hasClean = session.choices.some(([value]) => value === 'clean');
    if (!hasClean) delete saved.signal;
    session.savedClean = hasClean && embedded?.signal === 'clean';
    session.savedTechnique = !!embedded?.technique;
    ui.pCourse.hidden = !api.hasCourses(net);
    session.savedStroke = !!embedded?.stroke;
    const stroke = unique('stroke');
    if (['together','forward','reverse'].includes(stroke)) saved.stroke = stroke;
    const mix = drivePercent(params,'mix',0,100);
    if (!ui.pMixControl.hidden && mix != null) saved.mix = mix;
    const path = unique('signal');
    if (hasClean && (path === 'main' || path === 'clean')) saved.signal = path;
    const technique = unique('technique');
    if (technique !== 'clean' && session.choices.some(([value]) => value === technique)) {
      saved.technique = technique;
      if (fixedContact(technique) != null && saved.signal !== 'clean') saved.contact = null;
    }
    const air = unique('air');
    if (!ui.pAirControl.hidden && /^(0|[1-9][0-9]{0,3})$/.test(air) &&
        Number(air) <= 2000 && Number(air)%10 === 0) {
      saved = {...saved,airRiseMs:Number(air)};
    }
    ui.tagline.textContent = row.ports+(row.ports === 1 ? ' position' : ' positions')+' · '+
      row.elements+(row.elements === 1 ? ' element' : ' elements')+' · Simulated';
    ui.pExample = PhysicalNodes.evidence(row,net,index.upstream+'/tree/'+index.player_revision);
    status();
    ui.physical.hidden = false;
    choosePort(true,saved);
  }
  return {bind,open,close,previewSound,playing,rate:hzRate};
}
