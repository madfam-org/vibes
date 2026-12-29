// SPDX-License-Identifier: AGPL-3.0-only
// Keep source-assisted rendering, the original and the graph-only probe explicit.
let context, active, worker, descriptor, quietUntil = 0;
const recorded = row => catalog.excerpts && originOf(row) !== 'original';

function previewSettings(row, response) {
  const study = studyOf(row);
  const method = row.graph.meta?.provenance ? 'modal' : 'articulated';
  if (!recorded(row) || ui.listen.disabled) return {method};
  return {method:'spectral-v1', reference_hz:study.hz, speed:response.fundamental_hz / study.hz,
    texture:ui.texture.valueAsNumber / 100, fft_size:4096, hop_frames:1024, monitor:'centered-v1',
    excerpt:'/api/v1/excerpts?slug=' + encodeURIComponent(row.slug)};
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
      throw Error('Recording credit does not match the graph. Try Graph only.');
    }
    return item;
  });
}

function configureListening() {
  const compare = recorded(source);
  ui.comparison.hidden = ui.original.hidden = !compare;
  ui.listen.textContent = compare ? 'Model' : 'Preview sound';
  ui.audition.classList.toggle('compare', compare);
  ui.texture.value = 100;
  ui.amount.value = '100%';
  ui.recording.hidden = true;
  ui.format.textContent = '';
  ui.sourceNote.hidden = true;
  ui.sourceNote.textContent = '';
  if (!compare) return;
  const row = source;
  creditFor(row).then(item => {
    if (source !== row) return;
    const time = (item.end_frame - item.start_frame) / item.rate_hz;
    const layout = item.channels === 2 ? 'stereo' : 'mono';
    ui.recording.href = item.wav;
    ui.recording.download = row.slug + '.wav';
    ui.format.textContent = short(time) + ' s · ' + item.rate_hz / 1000 + ' kHz · '
      + item.bits + '‑bit ' + layout;
    ui.recording.hidden = false;
  }).catch(() => {}); // Graph analysis still works. An audition reports the actual error.
}

function listeningRange() {
  ui.graphOnly.disabled = false;
  if (!recorded(source)) return;
  const ratio = data.fundamental_hz / studyOf(source).hz;
  const {start_frame, end_frame, rate_hz} = source.graph.meta.provenance.analysis;
  const seconds = (end_frame - start_frame) / rate_hz / ratio;
  ui.listen.disabled = ui.texture.disabled = ratio < 0.25 || ratio > 4;
  ui.profile.textContent = ui.listen.disabled
    ? 'Model supports ¼× to 4× speed. Use Graph only at this frequency.'
    : 'Model · ' + short(ratio) + '× speed · ' + short(Math.min(4, seconds)) + ' s'
      + (seconds > 4 ? ' around the strongest attack.' : '.')
      + ' Original stays at 1×.';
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
    button.setAttribute('aria-pressed','false');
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
      reject(new Error('Audio processing unavailable. Try Graph only.'));
    };
    worker.onmessage = ({data}) => {
      signal.removeEventListener('abort', abort);
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.postMessage(job);
  });
}

async function preview(button, row, resolved, kind = 'model') {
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
    const detailed = recorded(row) && kind !== 'graph';
    const params = new URLSearchParams({complex:row.slug, frequency_hz:study.hz});
    if (row.excitation.role === 'string') params.set('length_mm',650);
    const [item, response] = await Promise.all([
      detailed ? creditFor(row) : null,
      resolved || (kind !== 'original' ? get('/api/v1/response?' + params, signal) : null),
      context.resume()
    ]);
    if (signal.aborted) return;
    const rate = context.sampleRate;
    let channels;
    if (detailed) {
      const original = kind === 'original';
      // Use the *reference* mode positions when decomposing the source, even
      // if some target modes have passed the response evaluator's upper limit.
      const modes = row.graph.nodes
        ? row.modes.map(m => ({hz:m.ratio * study.hz, t60_s:m.t60_s})) : response.modes;
      const result = await renderAudio({
        item, modes, rate, original, ratio:original ? 1 : response.fundamental_hz / study.hz,
        mix:button === ui.listen ? ui.texture.valueAsNumber / 100 : 1
      }, signal);
      channels = result.channels;
      if (!signal.aborted && ui.audition.contains(button)) {
        const {offsets, longestRun} = result.quality;
        const notes = [];
        if (offsets.some(x => x !== 0)) {
          notes.push('Playback removes a steady DC offset. The saved WAV keeps the original signal.');
        }
        if (longestRun >= 3) {
          notes.push('The source reaches full scale for ' + longestRun + ' samples in a row. You may hear clipping.');
        }
        ui.sourceNote.textContent = notes.join(' ');
        ui.sourceNote.hidden = !notes.length;
      }
    } else {
      ({channels} = await renderAudio({response, study, rate, articulated:!row.graph.meta?.provenance}, signal));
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
      const label = kind === 'original' ? 'Original' : detailed ? 'Model at ' + ui.texture.value + '% texture'
        : kind === 'graph' ? 'Graph only' : 'Simulation';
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
