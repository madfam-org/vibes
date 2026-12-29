// SPDX-License-Identifier: AGPL-3.0-only
// Graph synthesis is the default. Only explicit comparisons request a recording.
let context, active, worker, descriptor, quietUntil = 0;
const recorded = row => catalog.excerpts && originOf(row) !== 'original';
const fitted = row => row.graph.nodes?.some(n => n.type === 'resynthesize');
const layerFields = {detail:['detailLevel','detailAmount'], attacks:['attackLevel','attackAmount'],
  texture:['noiseLevel','noiseAmount']};

function layerScale(key) {
  const fraction = ui[layerFields[key][0]].valueAsNumber/100;
  // Use the exact same dB steps as a saved graph.
  const db = Number(Math.max(-96, 20*Math.log10(fraction)).toFixed(6));
  return 10**(db/20);
}

function previewSettings(row, response) {
  if (!fitted(row) || ui.listen.disabled) {
    return {method:row.graph.meta?.provenance ? 'modal' : 'articulated',
      frequency_hz:response.fundamental_hz, length_mm:response.length_mm};
  }
  const hz = studyOf(row).hz;
  return {method:'sinusoidal-noise-v1', reference_hz:hz, speed:response.fundamental_hz/hz,
    noise:layerScale('texture'), detail:layerScale('detail'), attacks:layerScale('attacks')};
}

function graphForSaving() {
  if (!fitted(source)) return source.graph;
  const graph = structuredClone(source.graph);
  const end = graph.nodes.find(node => node.id === graph.outputs.voice);
  const trims = {};
  for (const key of Object.keys(layerFields)) {
    const layer = graph.nodes.find(node => node.id === end.inputs[key]);
    const scale = layerScale(key);
    if (scale === 1) continue;
    const db = Math.max(-96, layer.params.gain_db+20*Math.log10(scale));
    layer.params.gain_db = trims[key] = Number(db.toFixed(6));
  }
  if (Object.keys(trims).length) {
    graph.meta.edits = {from:source.slug, version:source.version, layer_gains_db:trims};
  }
  return graph;
}

function graphJob(row, rate, response, adjust) {
  // The worker needs only these public graph fields, even offline.
  const {kernel, version, units, nodes, outputs} = row.graph;
  const {reference_hz} = nodes.find(node => node.id === outputs.voice).params;
  return {graph:{kernel, version, units, nodes, outputs}, rate,
    ratio:response ? response.fundamental_hz/reference_hz : 1,
    noise:adjust ? layerScale('texture') : 1, detail:adjust ? layerScale('detail') : 1,
    attacks:adjust ? layerScale('attacks') : 1};
}

function creditFor(row) {
  if (descriptor?.slug !== row.slug) {
    const request = get('/api/v1/excerpts?slug=' + encodeURIComponent(row.slug));
    descriptor = {slug:row.slug, request};
    request.catch(() => { if (descriptor?.request === request) descriptor = null; });
  }
  return descriptor.request.then(item => {
    const credit = row.graph.meta.provenance;
    if (item.slug !== row.slug || item.provenance.licence !== 'CC0-1.0'
        || !/^[a-f0-9]{64}$/.test(item.sha256) || item.wav !== '/api/v1/excerpts/' + item.sha256 + '.wav'
        || (credit.sha256 && item.source_sha256 !== credit.sha256)
        || item.provenance.creator !== credit.creator || item.provenance.library !== credit.library) {
      throw Error('Recording credit does not match the graph. Try the graph.');
    }
    return item;
  });
}

function configureListening() {
  const compare = recorded(source);
  const native = fitted(source);
  ui.comparison.hidden = false;
  ui.format.hidden = !native;
  ui.alternatives.hidden = !native && !compare;
  ui.original.hidden = ui.withSource.hidden = !compare;
  ui.layers.hidden = !native;
  ui.alternatives.open = false;
  ui.listen.textContent = native && compare ? 'Graph' : 'Play graph';
  ui.audition.classList.toggle('compare', native || compare);
  ui.texture.value = 100;
  ui.amount.value = '100%';
  for (const [field,out] of Object.values(layerFields)) {
    ui[field].value = 100;
    ui[out].value = '100%';
    ui[field].setAttribute('aria-valuetext', '100%');
  }
  ui.format.textContent = '';
  ui.sourceNote.hidden = true;
  ui.sourceNote.textContent = '';
  if (native) {
    const {channels, samples} = source.graph.nodes.find(n => n.type === 'contour').params;
    ui.format.textContent = 'Graph · 44.1 kHz ' + (channels === 2 ? 'stereo' : 'mono') +
      ' · ' + short(samples/44100) + ' s at reference';
  }
}

function disablePreviews() {
  ui.assisted.disabled = ui.graphOnly.disabled = ui.listen.disabled = true;
  ui.savePlayer.disabled = ui.renderWav.disabled = ui.export.disabled = true;
}

function listeningRange() {
  ui.graphOnly.disabled = false;
  ui.renderWav.disabled = ui.savePlayer.disabled = false;
  if (!fitted(source)) return;
  const reference = source.graph.nodes.find(n => n.type === 'resynthesize').params.reference_hz;
  const ratio = data.fundamental_hz/reference;
  const {samples} = source.graph.nodes.find(n => n.type === 'contour').params;
  const seconds = samples/44100/ratio;
  const outside = ratio < .25 || ratio > 4;
  ui.listen.disabled = ui.texture.disabled = ui.assisted.disabled = ui.renderWav.disabled = outside;
  ui.savePlayer.disabled = outside;
  if (outside) ui.alternatives.open = true;
  ui.profile.textContent = outside
    ? 'Graph range is '+short(reference/4)+'–'+short(Math.min(20000,reference*4))+
      ' Hz. Use the modal probe here.'
    : short(ratio)+'× speed · '+short(Math.min(4,seconds))+' s'+
      (seconds > 4 ? ' around the strongest attack.' : '.')+
      (recorded(source) ? ' Original stays at 1×.' : '');
}

function graphCredits(row, settings) {
  const encoder = new TextEncoder();
  const credit = row.graph.meta.provenance;
  const notes = [
    'Synthesized from the MIT sound graph '+row.slug+' v'+row.version+'.',
    'https://github.com/madfam-org/sound-hyperobjects/tree/main/'+row.slug
  ];
  if (credit) {
    const {start_frame, end_frame} = credit.analysis;
    notes.push('Calibration source '+credit.library+' by '+credit.creator+' ('+credit.licence+')',
      credit.url, credit.licence_url, credit.credits,
      'Frames ['+start_frame+', '+end_frame+'). SHA-256 '+credit.sha256+'.');
  }
  const d = credit?.dataset;
  if (d) notes.push(d.title+' by '+d.creator, d.source, d.licence, d.licence_url, d.changes);
  notes.push('Graph render '+JSON.stringify(settings));
  const fields = {INAM:row.slug+' (graph synthesis)', ISFT:'Vibes', ICMT:notes.filter(Boolean).join(' ')};
  const chunks = Object.entries(fields).map(([key, value]) => {
    const text = encoder.encode(value);
    const size = text.length+1;
    const chunk = new Uint8Array(8+size+size%2);
    chunk.set(encoder.encode(key));
    new DataView(chunk.buffer).setUint32(4, size, true);
    chunk.set(text,8);
    return chunk;
  });
  const header = encoder.encode('LIST    INFO');
  new DataView(header.buffer).setUint32(4, 4+chunks.reduce((n,c) => n+c.length,0), true);
  return new Blob([header,...chunks]);
}

function wavBlob(channels, credits) {
  const count = channels.length, size = channels[0].length*3*count;
  const bytes = new Uint8Array(44+size+size%2), header = new DataView(bytes.buffer);
  const text = (at, tag) => bytes.set(new TextEncoder().encode(tag), at);
  text(0,'RIFF'); text(8,'WAVEfmt '); text(36,'data');
  header.setUint32(4, bytes.length+credits.size-8, true);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, count, true);
  header.setUint32(24, 44100, true);
  header.setUint32(28, 44100*3*count, true);
  header.setUint16(32, 3*count, true);
  header.setUint16(34, 24, true);
  header.setUint32(40, size, true);
  let cursor = 44;
  for (let i = 0; i < channels[0].length; i++) {
    for (const ch of channels) {
      const sample = Math.round(8388607*ch[i]);
      bytes[cursor++] = sample;
      bytes[cursor++] = sample >> 8;
      bytes[cursor++] = sample >> 16;
    }
  }
  return new Blob([bytes,credits], {type:'audio/wav'});
}

function playerBlob(template, row, graph, settings) {
  const slot = 'id="documents">[]</script>';
  if (!template.includes(slot)) throw Error('The player is unavailable. Save the graph and try again.');
  const {speed, frequency_hz, length_mm} = settings;
  const item = {name:row.name.en, slug:row.slug, graph,
    ...(speed ? {speed} : {drive:{frequency_hz,length_mm}})};
  const json = JSON.stringify([item]).replaceAll('<','\\u003c');
  return new Blob([template.replace(slot, () => 'id="documents">'+json+'</script>')], {type:'text/html'});
}

async function saveSound(button) {
  const current = active?.button === button;
  stopPreview();
  if (current) return;
  const session = {button, original:button.textContent, abort:new AbortController()};
  active = session;
  const {signal} = session.abort;
  button.textContent = 'Cancel download';
  button.setAttribute('aria-busy', 'true');
  try {
    if (button === ui.savePlayer) {
      const row = source, graph = graphForSaving(), settings = previewSettings(row, data);
      const res = await fetch('/api/v1/player', {signal, redirect:'error'});
      if (!res.ok) throw Error('The player could not be loaded. Save the graph and try again.');
      const template = await res.text();
      if (signal.aborted) return;
      download(row.slug+'.offline.html', playerBlob(template,row,graph,settings));
    } else if (button === ui.recording) {
      const item = await creditFor(source);
      if (signal.aborted) return;
      const link = document.createElement('a');
      link.href = item.wav;
      link.download = source.slug+'.original.wav';
      link.click();
    } else {
      const credits = graphCredits(source, previewSettings(source, data));
      const job = fitted(source) ? graphJob(source,44100,data,true)
        : {study:studyOf(source), response:data, rate:44100, articulated:true};
      const {channels} = await renderAudio(job, signal);
      if (signal.aborted) return;
      download(source.slug+'.graph.wav', wavBlob(channels, credits));
    }
    stopPreview();
  } catch (err) {
    if (signal.aborted) return;
    stopPreview();
    ui.audioError.textContent = err.message || 'Could not save this file.';
    ui.audioError.hidden = false;
  }
}

function stopPreview() {
  if (active) {
    const {button, original, abort, node, gain} = active;
    active = null;
    abort.abort();
    if (node) {
      node.onended = null;
      const now = context.currentTime;
      quietUntil = now + 0.005;
      gain.gain.setValueAtTime(1, now);
      gain.gain.linearRampToValueAtTime(0, quietUntil);
      node.stop(quietUntil);
    }
    if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed','false');
    button.removeAttribute('aria-busy');
    button.textContent = original;
  }
  ui.audioError.hidden = true;
}

function renderAudio(job, signal) {
  return new Promise((resolve, reject) => {
    worker ??= new Worker('/listen-worker.js');
    const abort = () => {
      worker.terminate();
      worker = null;
      reject(new Error('Preview stopped.'));
    };
    signal.addEventListener('abort', abort, {once:true});
    worker.onerror = () => {
      signal.removeEventListener('abort', abort);
      worker.terminate();
      worker = null;
      reject(new Error('Audio processing unavailable. Reload the lab to try again.'));
    };
    worker.onmessage = ({data}) => {
      signal.removeEventListener('abort', abort);
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.postMessage(job);
  });
}

async function preview(button, row, resolved, kind = 'graph') {
  const current = active?.button === button;
  stopPreview();
  if (current) return;
  const study = studyOf(row);
  const session = {button, original:button.textContent, abort:new AbortController()};
  const signal = session.abort.signal;
  active = session;
  button.textContent = 'Stop';
  button.setAttribute('aria-pressed','true');
  button.setAttribute('aria-busy','true');
  try {
    context ??= new AudioContext();
    const compare = kind === 'assisted' || kind === 'original';
    const resume = context.resume();
    const loading = row.graph.nodes || originOf(row) === 'original'
      ? row : get('/api/v1/complexes?slug='+encodeURIComponent(row.slug), signal);
    const [studyRow] = await Promise.all([loading, resume]);
    if (signal.aborted) return;
    const rate = context.sampleRate;
    let channels, label;
    if (fitted(studyRow) && kind === 'graph') {
      const job = graphJob(studyRow, rate, resolved, button === ui.listen);
      ({channels} = await renderAudio(job, signal));
      label = 'Native graph';
    } else if (compare) {
      const original = kind === 'original';
      const item = await creditFor(studyRow);
      if (signal.aborted) return;
      const modes = studyRow.modes.map(m => ({hz:m.ratio*study.hz, t60_s:m.t60_s}));
      const result = await renderAudio({
        item, modes, rate, original, ratio:original ? 1 : resolved.fundamental_hz/study.hz,
        mix:ui.texture.valueAsNumber/100
      }, signal);
      channels = result.channels;
      label = original ? 'Original' : 'Source mix at '+ui.texture.value+'% texture';
      if (!signal.aborted) {
        const {offsets, longestRun} = result.quality;
        const notes = ['Original · '+item.bits+'‑bit '+(item.channels === 2 ? 'stereo' : 'mono')+'.'];
        if (offsets.some(x => x !== 0)) {
          notes.push('Playback removes a steady DC offset. The saved original WAV keeps the signal.');
        }
        if (longestRun >= 3) {
          notes.push('The source reaches full scale for '+longestRun+' samples in a row. You may hear clipping.');
        }
        ui.sourceNote.textContent = notes.join(' ');
        ui.sourceNote.hidden = false;
      }
    } else {
      const params = new URLSearchParams({complex:row.slug, frequency_hz:study.hz});
      if (row.excitation.role === 'string') params.set('length_mm',650);
      const response = resolved || await get('/api/v1/response?'+params, signal);
      if (signal.aborted) return;
      ({channels} = await renderAudio({response, study, rate, articulated:!row.graph.meta?.provenance}, signal));
      label = kind === 'modal' ? 'Modal probe' : 'Authored graph';
    }

    if (signal.aborted) return;
    const buffer = context.createBuffer(channels.length, channels[0].length, rate);
    channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
    const node = context.createBufferSource(), gain = context.createGain();
    node.buffer = buffer;
    node.connect(gain).connect(context.destination);
    node.onended = () => {
      if (active === session) {
        session.node = null;
        stopPreview();
      }
    };
    button.removeAttribute('aria-busy');
    node.start(Math.max(quietUntil, context.currentTime));
    session.node = node;
    session.gain = gain;
    if (ui.audition.contains(button)) {
      inspectPreview(channels, rate, label);
    }
  } catch (error) {
    if (signal.aborted) return;
    stopPreview();
    ui.audioError.textContent = error.message || 'Audio unavailable. Check browser playback settings.';
    ui.audioError.hidden = false;
  }
}

// Keep just the last inspected audition. Analysis starts only on expanding the
// inspector and can be discarded independently of the playback worker.
let heard, analysisWorker;
function clearInspection() {
  analysisWorker?.terminate();
  analysisWorker = heard = null;
  ui.timePlot.hidden = true;
  ui.measurement.textContent = 'Preview a sound to inspect the frequencies you heard.';
}

function inspectPreview(channels, rate, label) {
  clearInspection();
  heard = {channels, rate, label};
  ui.measurement.textContent = label;
  inspectIfOpen();
}

function inspectIfOpen() {
  if (!ui.inspector.open || !heard || analysisWorker || !heard.channels) return;
  const current = heard;
  ui.measurement.textContent = 'Measuring ' + current.label.toLowerCase() + '…';
  const worker = analysisWorker = new Worker('/listen-worker.js');
  const finish = () => {
    worker.terminate();
    if (worker === analysisWorker) analysisWorker = null;
  };
  worker.onerror = () => {
    finish();
    if (heard === current) ui.measurement.textContent = 'Analysis unavailable. Preview again to retry.';
  };
  worker.onmessage = ({data}) => {
    finish();
    if (heard !== current) return;
    if (data.error) {
      ui.measurement.textContent = data.error;
      return;
    }
    const {width, height, high, frames, pixels, resolution} = data;
    const canvas = ui.spectrogram;
    canvas.width = width;
    canvas.height = height;
    const drawing = canvas.getContext('2d');
    const image = drawing.createImageData(width, height);
    // White to Garden Block purple. Equal steps represent equal dB intervals.
    pixels.forEach((amount, i) => {
      image.data.set([255 - amount*167/255, 255 - amount*205/255, 255 - amount*144/255, 255], i*4);
    });
    drawing.putImageData(image, 0, 0);
    const tick = value => value >= 1000 ? +(value / 1000).toFixed(1) + ' kHz' : Math.round(value) + ' Hz';
    ui.highBand.textContent = tick(high);
    ui.midBand.textContent = tick(high * (20/high) ** (1/3));
    ui.lowBand.textContent = tick(high * (20/high) ** (2/3));
    ui.timeEnd.textContent = short(frames.at(-1).time) + ' s';
    ui.measurement.textContent = current.label + ' · ' + short(current.rate / 1000)
      + ' kHz · ' + short(resolution) + ' Hz per bin';
    ui.timePlot.hidden = false;
    ui.moment.max = width - 1;
    ui.moment.value = frames.reduce((best, frame, i) =>
      (frame.db ?? -Infinity) > (frames[best].db ?? -Infinity) ? i : best, 0);
    ui.moment.oninput = () => {
      const i = ui.moment.valueAsNumber;
      const frame = frames[i], time = short(frame.time) + ' s';
      ui.cursor.style.left = (100 * (i + 0.5) / width) + '%';
      ui.moment.setAttribute('aria-valuetext', time);
      ui.readout.value = time + (frame.db === null ? ' · Silence'
        : ' · Strongest bin ' + short(frame.hz) + ' Hz · ' + frame.db.toFixed(1) + ' dBFS RMS');
    };
    ui.moment.oninput();
    canvas.onclick = event => {
      const bounds = canvas.getBoundingClientRect();
      ui.moment.value = Math.floor(width * (event.clientX - bounds.left) / bounds.width);
      ui.moment.oninput();
    };
  };
  const {channels, rate} = current;
  worker.postMessage({inspect:channels, rate}, channels.map(c => c.buffer));
  current.channels = null;
}
