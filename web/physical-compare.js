// SPDX-License-Identifier: AGPL-3.0-only
// A recording belongs to one position in this tab. Only the independent
// model channels travel to the comparison worker, never the reverse.
function createTakeComparison(start, current, halt) {
  let reader, worker, ready = false, version = 0, result, metadata;
  const message = text => {ui.pTakeStatus.textContent = text;};

  function stop() {
    if ([ui.pHearTake,ui.pHearModel].includes(active?.button)) stopPreview();
  }
  function clear(note = '') {
    stop();
    reader?.abort();
    reader = null;
    worker?.terminate();
    worker = null;
    ready = false;
    version++;
    result = metadata = null;
    ui.pTakeFile.value = ui.pTakeName.textContent = '';
    ui.pChooseTake.textContent = 'Choose WAV';
    ui.pDropTake.hidden = ui.pTakeResult.hidden = true;
    ui.pTakePlot.width = 0;
    for (const label of [ui.pTakeBands,ui.pTakeLevel,ui.pTakeOverlap,ui.pTakeRise,ui.pModelRise,ui.pTakeTop,ui.pModelTop,ui.pTakeCaution]) {
      label.textContent = '';
    }
    message(note);
  }

  function pending(note = 'Rendering the model…') {
    if (!worker) return;
    stop();
    version++;
    result = metadata = null;
    ui.pTakeResult.hidden = true;
    if (ready) message(note);
  }
  function match() {
    if (!ready) return;
    const pair = current();
    if (!pair) return pending('Choose a valid drive frequency to compare.');
    if (!pair.channels) return pending();
    metadata = pair.model;
    message('Comparing from the start of each sound…');
    worker.postMessage({id:++version,channels:pair.channels});
  }

  function draw() {
    if (result && ui.pCompare.open && ui.pTakePlot.clientWidth) PhysicalPlots.comparison(result);
  }
  function show(data) {
    result = data;
    const {reference,model,metrics} = result;
    ui.pTakeBands.textContent = metrics.bands_db.toFixed(2)+' dB';
    ui.pTakeLevel.textContent = metrics.level_db.toFixed(2)+' dB';
    ui.pTakeOverlap.textContent = metrics.overlap.toFixed(3);
    ui.pTakeRise.textContent = short(reference.rise_ms)+' ms';
    ui.pModelRise.textContent = short(model.rise_ms)+' ms';
    const peak = v => v ? Number(v.toFixed(1))+' Hz' : 'No peak';
    const a = reference.strongest_320ms_hz, b = model.strongest_320ms_hz;
    ui.pTakeTop.textContent = peak(a);
    ui.pModelTop.textContent = peak(b);
    const warnings = [...reference.flags];
    if (a && b && Math.abs(1200*Math.log2(a/b))>50) {
      warnings.push('The strongest peaks differ. Check the playing position and tuning. A harmonic can be louder than the fundamental.');
    }
    ui.pTakeCaution.textContent = warnings.join(' ');
    message(short(reference.rate/1000)+' kHz · '+reference.bits+'-bit '+(reference.format==='float'?'float':'PCM')
      +' · '+(reference.channels===1?'mono':'stereo')+' · Onset at '+short(reference.onset_ms)+' ms');
    ui.pTakeResult.hidden = false;
    draw();
  }
  function select(file) {
    halt();
    stopPreview();
    clear();
    if (file.size>40*1024*1024) return message('Choose a WAV up to 40 MiB.');
    ui.pTakeName.textContent = file.name;
    ui.pChooseTake.textContent = 'Replace WAV';
    ui.pDropTake.hidden = false;
    message('Checking the take…');
    const failed = () => clear('This browser could not start the local comparison. The model is still available.');
    try {
      const job = worker = start();
      job.onerror = () => {if (worker===job) failed();};
      job.onmessage = ({data}) => {
        if (worker!==job || (data.id!=null && data.id!==version)) return;
        if (data.error) return clear(data.error);
        if (data.ready) {
          ready = true;
          match();
        } else show(data.result);
      };
      // WebKit cannot always dereference a File from an opaque local worker.
      // Read asynchronously here. Only the bytes cross to the worker.
      reader = new FileReader();
      reader.onerror = () => {
        if (worker===job) clear('Could not read this file. Choose a local WAV.');
      };
      reader.onload = () => {
        if (worker!==job) return;
        const bytes = reader.result;
        reader = null;
        job.postMessage({bytes},[bytes]);
      };
      reader.readAsArrayBuffer(file);
    } catch {
      failed();
    }
  }

  function audition(button,i) {
    if (!result) return;
    halt();
    const samples = result.previews[i];
    return playPreview(button,() => ({rate:48000,channels:[samples]}));
  }
  function bind() {
    ui.pChooseTake.onclick = () => ui.pTakeFile.click();
    ui.pTakeFile.onchange = () => {
      const file = ui.pTakeFile.files[0];
      if (file) select(file);
    };
    ui.pDropTake.onclick = () => {
      clear('Take removed.');
      ui.pChooseTake.focus();
    };
    ui.pHearTake.onclick = () => audition(ui.pHearTake,0);
    ui.pHearModel.onclick = () => audition(ui.pHearModel,1);
    ui.pTakeSave.onclick = () => {
      if (!result || !metadata) return;
      const {metrics,model,reference} = result;
      download(metadata.slug+'-'+metadata.port+'.comparison.json',{
        method:'vibes-local-take-v1',analysis_rate_hz:48000,aligned_ms:820,
        envelope_step_ms:5,first_centre_ms:2.5,band_count:46,last_band_window_ms:740,
        model:{...metadata,...model},reference,metrics,
      });
    };
    ui.pCompare.ontoggle = () => ui.pCompare.open ? draw() : stop();
    new ResizeObserver(draw).observe(ui.pTakePlot);
    window.addEventListener('pagehide',() => clear());
  }

  return {bind,clear,match,pending};
}
