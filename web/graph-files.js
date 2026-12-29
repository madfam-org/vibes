// SPDX-License-Identifier: AGPL-3.0-only
// Shared by the lab and the local player. No recording access or network dependencies.
const layerFields = {detail:['detailLevel','detailAmount'], attacks:['attackLevel','attackAmount'],
  texture:['noiseLevel','noiseAmount']};

function resetLayerControls(controls, graph) {
  const nodes = graph?.nodes;
  const voice = nodes?.find(n => n.id === graph.outputs.voice);
  for (const [key,[field,out]] of Object.entries(layerFields)) {
    const input = controls[field];
    const p = nodes?.find(n => n.id === voice?.inputs[key])?.params;
    let reason = '';
    if (p && key === 'attacks' && !p.events.length) reason = 'No events';
    else if (p && key === 'detail' && !p.rows.some(Boolean)) reason = 'No tones';
    else if (p?.gain_db === -96) reason = 'At −96 dB';
    input.disabled = Boolean(reason);
    input.value = 100;
    controls[out].value = reason || '100%';
    input.setAttribute('aria-valuetext', controls[out].value);
  }
}

function layerTrim(graph, controls, key) {
  const end = graph.nodes.find(node => node.id === graph.outputs.voice);
  const layer = graph.nodes.find(node => node.id === end.inputs[key]);
  const base = layer.params.gain_db;
  const input = controls[layerFields[key][0]];
  const fraction = input.disabled ? 1 : input.valueAsNumber/100;
  // A slider trims the file's stored gain. Respect the -96 dB floor even on re-edit.
  const db = fraction === 1 ? base : Number(Math.max(-96, base+20*Math.log10(fraction)).toFixed(6));
  return {layer, db, scale:10**((db-base)/20)};
}

function trimmedGraph(row, controls) {
  if (!row.graph.nodes.some(n => n.type === 'resynthesize')) return row.graph;
  const graph = structuredClone(row.graph);
  const edits = graph.meta?.edits;
  const trims = {...edits?.layer_gains_db};
  let changed = false;
  for (const key of Object.keys(layerFields)) {
    const {layer,db} = layerTrim(graph,controls,key);
    if (db === layer.params.gain_db) continue;
    layer.params.gain_db = trims[key] = db;
    changed = true;
  }
  if (changed) {
    graph.meta ??= {};
    graph.meta.edits = {from:edits?.from ?? row.slug, version:edits?.version ?? row.version,
      layer_gains_db:trims};
  }
  return graph;
}

function graphCredits(row, settings) {
  const encoder = new TextEncoder();
  const credit = row.graph.meta?.provenance;
  const version = row.version ? ' v'+row.version : '';
  const label = row.graph.meta?.licence === 'MIT' ? 'MIT sound graph ' : 'sound graph ';
  const notes = ['Synthesized from the '+label+row.slug+version+'.'];
  if (row.version) notes.push('https://github.com/madfam-org/sound-hyperobjects/tree/main/'+row.slug);
  if (credit) {
    const {start_frame, end_frame} = credit.analysis || {};
    notes.push('Calibration source '+credit.library+' by '+credit.creator+' ('+credit.licence+')',
      credit.url, credit.licence_url, credit.credits,
      Number.isInteger(start_frame) && Number.isInteger(end_frame) &&
        'Frames ['+start_frame+', '+end_frame+'). SHA-256 '+credit.sha256+'.');
  }
  const d = credit?.dataset;
  if (row.graph.meta?.edits) notes.push('Stored edits '+JSON.stringify(row.graph.meta.edits));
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
