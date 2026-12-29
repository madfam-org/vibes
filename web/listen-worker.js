// SPDX-License-Identifier: AGPL-3.0-only
// A single take lives here, off the main thread. The page can terminate a
// pending transfer or analysis when another sound is selected.
'use strict';
importScripts('/dsp.js', '/spectral.js', '/preview.js', '/native.js');

let cached, synthesis;

// A cache miss can always be rendered again from the graph. This branch
// deliberately has no recording descriptor, fetch or original-sample input.
function graphSound({graph, rate, ratio, noise, detail, attacks}) {
  const key = JSON.stringify(graph);
  if (synthesis?.key !== key) synthesis = {key, program:NativeSound.prepare(graph)};
  return NativeSound.render(synthesis.program, rate, ratio, noise, detail, attacks);
}
async function loadTake(item, modes) {
  if (cached?.id === item.sha256) return cached;
  if (!/^[a-f0-9]{64}$/.test(item.sha256)
      || item.wav !== '/api/v1/excerpts/' + item.sha256 + '.wav'
      || item.provenance.licence !== 'CC0-1.0' || item.bytes > 1100000) {
    throw Error('Unrecognized recording.');
  }
  const response = await fetch(item.wav, {redirect:'error'});
  if (!response.ok) throw Error('The original excerpt is unavailable. Try the graph.');
  const buffer = await response.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const id = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,'0')).join('');
  if (id !== item.sha256) throw Error('The excerpt failed verification. Try the graph.');
  const channels = readPCM(buffer, item);
  cached = {id, channels, rate:item.rate_hz, bits:item.bits, modes};
  return cached;
}

self.onmessage = async event => {
  try {
    const {item, modes, rate, ratio, mix, original} = event.data;
    if (event.data.inspect) {
      const result = inspectSignal(event.data.inspect, rate);
      self.postMessage(result, [result.pixels.buffer]);
      return;
    }
    if (event.data.graph) {
      const channels = graphSound(event.data);
      self.postMessage({channels}, channels.map(c => c.buffer));
      return;
    }
    if (!item) {
      const {response, study, articulated} = event.data;
      const samples = previewSamples(response, study, rate, articulated);
      const gain = level([samples]);
      for (let i = 0; i < samples.length; i++) samples[i] *= gain;
      self.postMessage({channels:[samples]}, [samples.buffer]);
      return;
    }
    const take = await loadTake(item, modes);
    const slot = original ? 'direct' : 'model';
    const key = original ? String(rate) : [rate, ratio, mix].join('/');
    if (take[slot]?.key !== key) {
      take[slot] = {key, channels:renderTake(take, rate, ratio, mix, original)};
    }
    const channels = take[slot].channels.map(c => c.slice());
    self.postMessage({channels, quality:take.quality}, channels.map(c => c.buffer));
  } catch (error) {
    self.postMessage({error:error.message || 'Could not process this sound. Reload the lab to try again.'});
  }
};
