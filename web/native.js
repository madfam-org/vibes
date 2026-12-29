// SPDX-License-Identifier: AGPL-3.0-only
// Sound pack 1.2. A closed, deterministic renderer for validated native graphs.
// Its only inputs are graph controls, device rate, frequency ratio and layer trims.
'use strict';

const NativeSound = (dsp => {
  const rate = 44100, tau = 2 * Math.PI;
  const bands = [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,
    26,29,33,38,43,49,56,64,73,83,95,108,123,140,159,181,206,235,267,304,347,395,450,512];
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
  const lut = new Uint8Array(128).fill(255);
  for (let i = 0; i < alphabet.length; i++) lut[alphabet.charCodeAt(i)] = i;
  const plans = new Map([128,512,1024,2048].map(n => [n, dsp.transformPlan(n)]));
  const amplitudes = Float64Array.from({length:512}, (_, i) => i === 511 ? 0 : 10 ** (-i/80));
  const noiseLevels = Float64Array.from({length:64}, (_, i) => i === 63 ? 0 : 1.45*10 ** (-1.5*i/20));

  function check(ok) {
    if (!ok) throw Error('Invalid native sound graph.');
  }
  function bounded(x, low, high) {
    check(Number.isFinite(x) && x >= low && x <= high);
    return x;
  }
  function digit(row, i) {
    const v = lut[row.charCodeAt(i)];
    check(v < 64);
    return v;
  }
  function field(row, i) {
    return (digit(row, i) << 12) + (digit(row, i+1) << 6) + digit(row, i+2);
  }

  // Resolve the actual edges, independent of node identifiers, order or provenance.
  function routes(graph) {
    check(graph?.kernel === 'sound' && graph.version === '1.2.0' && graph.units === 'mm' &&
      Array.isArray(graph.nodes) && Object.keys(graph.outputs).length === 1);
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    check(nodes.size === graph.nodes.length);
    function take(id, type) {
      const node = nodes.get(id);
      check(typeof id === 'string' && id && node?.type === type);
      nodes.delete(id);
      return node;
    }
    return {nodes, take};
  }

  function model({nodes, take}, id) {
    const env = take(id, 'envelope');
    const body = take(env.inputs.spectrum, 'resonate');
    const kind = nodes.get(body.inputs.excitation)?.type;
    check(['excite','pluck','strike'].includes(kind));
    const contact = take(body.inputs.excitation, kind);
    take(contact.inputs.drive, 'drive');
    const damping = [];
    let source = body.inputs.modes;
    while (nodes.get(source)?.type === 'decay') {
      const step = take(source, 'decay');
      damping.unshift(bounded(step.params.factor, .01, 100));
      source = step.inputs.modes;
    }
    const partials = take(source, 'partials').params.modes;
    check(Array.isArray(partials) && partials.length > 0 && partials.length <= 32);
    const modes = partials.map(({ratio, gain, t60_s}, i) => {
      check(i ? ratio > partials[i-1].ratio : ratio === 1);
      if (kind === 'pluck') check(Number.isInteger(ratio));
      check(Number.isFinite(t60_s));
      const decay = damping.reduce((t,k) => Math.round(t*k*1e9)/1e9, t60_s);
      return {ratio:bounded(ratio, 1, 128), gain:bounded(gain, Number.MIN_VALUE, 1),
        t60_s:bounded(decay, .06, 8)};
    });
    return {contact, modes, attack:bounded(env.params.attack_ms, .1, 50)};
  }

  // Resolve authored studies from their actual connections, including a
  // pluck's standing-wave nodes. The lab can pass a tuned drive and span.
  function authored(graph, drive = {}) {
    const path = routes(graph);
    const base = model(path, graph.outputs.voice);
    check(!path.nodes.size);
    const string = base.contact.type === 'pluck';
    const study = graph.meta?.study ?? {family:'instruments', hz:220,
      tags:string ? ['guitar','string','pluck','fretboard'] : ['tine','metal','strike']};
    const hz = bounded(drive.frequency_hz ?? study.hz, 1, 20000);
    const length = string ? bounded(drive.length_mm ?? 650, Number.MIN_VALUE, 10000) : undefined;
    const fraction = string ? bounded(base.contact.params.from_saddle_mm/length, Number.MIN_VALUE, 1) : 0;
    check(fraction < 1);
    const modes = [];
    let total = 0;
    for (const {ratio,gain,t60_s} of base.modes) {
      const frequency = Number((hz*ratio).toFixed(8));
      if (frequency >= 24000) break;
      const weight = string ? gain*Math.abs(Math.sin(Math.PI*ratio*fraction)) : gain;
      if (weight <= 1e-12) continue;
      total += weight;
      modes.push({hz:frequency,gain:weight,t60_s});
    }
    check(modes.length && modes[0].hz === hz);
    for (const m of modes) m.gain = Number((.9*m.gain/total).toFixed(12));
    return {study, response:{fundamental_hz:hz, attack_ms:base.attack, modes,
      ...(string ? {length_mm:length} : {})}};
  }

  function compile(graph) {
    const path = routes(graph), {nodes, take} = path;
    const end = take(graph.outputs.voice, 'resynthesize');
    const reference = bounded(end.params.reference_hz, 1, 20000);
    const inputs = end.inputs;
    const base = model(path, inputs.model);
    check(base.contact.type === 'excite');
    const modes = base.modes.map(({ratio,gain,t60_s}) => {
      const hz = reference*ratio;
      return {hz, width:Math.max(22, .015*hz), gain, decay:t60_s};
    });
    const motion = take(inputs.motion, 'contour').params;
    const {samples, channels, levels} = motion;
    check(Number.isInteger(samples) && samples >= 64 && samples <= 4*rate);
    check(channels === 1 || channels === 2);
    check(typeof levels === 'string' && levels.length === 2*Math.ceil(samples/32));
    function part(key, size) {
      const node = take(inputs[key], key === 'texture' ? 'noise_bands' : 'sinusoids');
      const {window, seed, gain_db, rows} = node.params;
      if (key === 'texture') check(Number.isInteger(seed) && seed > 0 && seed < 2**32);
      else check(window === size);
      check(Array.isArray(rows) && rows.length === Math.ceil(samples*4/size)+3);
      return {size, seed, gain:10**(bounded(gain_db, -96, 12)/20), rows};
    }
    const steady = part('steady', 2048), detail = part('detail', 512), texture = part('texture', 1024);
    const {events, gain_db} = take(inputs.attacks, 'transients').params;
    const count = Math.ceil(samples/32)+3;
    check(Array.isArray(events) && events.length <= count);
    const attacks = {size:128, gain:10**(bounded(gain_db, -96, 12)/20), rows:Array(count).fill('')};
    let last = -1;
    for (const event of events) {
      check(typeof event === 'string' && event.length > 3);
      const frame = field(event,0);
      check(last < frame && frame < count);
      attacks.rows[frame] = event.slice(3);
      last = frame;
    }
    check(!nodes.size);
    return {modes, motion, steady, detail, attacks, texture, reference, attack:base.attack};
  }

  function layer({motion:{samples,channels}}, n) {
    const plan = plans.get(n);
    const buffers = Array.from({length:channels}, () => ({
      real:new Float64Array(n), imag:new Float64Array(n), output:new Float64Array(samples)
    }));
    function add(frame) {
      const start = (frame-3)*n/4;
      for (const {real,imag,output} of buffers) {
        // Center the phases and reflect positive frequencies before the inverse.
        for (let k = 1; k < n/2; k++) {
          const sign = k & 1 ? -1 : 1;
          real[n-k] = real[k] *= sign;
          imag[k] *= sign;
          imag[n-k] = -imag[k];
        }
        dsp.transform(real, imag, 1, plan);
        const end = Math.min(n, samples-start);
        for (let i = Math.max(0,-start); i < end; i++) {
          output[start+i] += real[i]*plan.hann[i]/6;
        }
        real.fill(0);
        imag.fill(0);
      }
    }
    return {buffers, add, result:buffers.map(b => b.output)};
  }

  function lobe(x) {
    if (!x) return 1;
    if (Math.abs(1-x*x) <= 1e-10) return .5;
    return Math.sin(Math.PI*x)/(Math.PI*x*(1-x*x));
  }

  function oscillators(program, part) {
    const {size:n, rows} = part;
    const {buffers,add,result} = layer(program, n);
    const stride = 3+3*buffers.length;
    const weights = new Float64Array(11);
    for (let frame = 0; frame < rows.length; frame++) {
      const row = rows[frame];
      check(typeof row === 'string' && !(row.length%stride) &&
        row.length <= stride*(n === 2048 ? 40 : n === 512 ? 20 : 7));
      if (!row) continue;
      const time = Math.max(0, (frame-1)*n/(4*rate));
      const modes = n === 2048 ? program.modes.map(mode => ({
        ...mode, amplitude:mode.gain * 10**(-3*time/mode.decay)
      })) : [];
      for (let i = 0; i < row.length; i += stride) {
        const hz = bounded(field(row,i), 100, 220000)/10;
        const at = hz*n/rate, first = Math.floor(at+.5)-5;
        let color = 1;
        for (const mode of modes) {
          const distance = (hz-mode.hz)/mode.width;
          color = Math.max(color, 1+mode.amplitude/(1+distance*distance));
        }
        for (let j = 0; j < 11; j++) weights[j] = color*lobe(first+j-at);
        for (let c = 0; c < buffers.length; c++) {
          const {real,imag} = buffers[c];
          const serial = field(row,i+3+3*c);
          const a = amplitudes[serial >> 9], angle = tau*(serial & 511)/512;
          const re = a*Math.cos(angle), im = a*Math.sin(angle);
          for (let j = 0; j < 11; j++) {
            const k = first+j, index = Math.abs(k);
            if (!index || index >= n/2) continue;
            real[index] += re*weights[j];
            imag[index] += (k > 0 ? im : -im)*weights[j];
          }
        }
      }
      add(frame);
    }
    return result;
  }

  function texture(program) {
    const {buffers,add,result} = layer(program, 1024);
    const [left,right] = buffers;
    const {rows,seed} = program.texture;
    let state = seed;
    function random() {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0)/4294967296;
    }
    for (let frame = 0; frame < rows.length; frame++) {
      const row = rows[frame];
      check(typeof row === 'string' && row.length === (right ? 144 : 48));
      for (let band = 0; band < 48; band++) {
        const a = noiseLevels[digit(row,band)];
        const b = right ? noiseLevels[digit(row,band+48)] : 0;
        const corr = right ? (digit(row,band+96)-31)/31 : 0;
        check(corr <= 1);
        const side = Math.sqrt(1-corr*corr);
        for (let k = bands[band]; k < bands[band+1]; k++) {
          const phase = tau*random(), re = Math.cos(phase), im = Math.sin(phase);
          left.real[k] = a*re;
          left.imag[k] = a*im;
          if (right) {
            const s = random() >= .5 ? side : -side;
            right.real[k] = b*(re*corr-im*s);
            right.imag[k] = b*(re*s+im*corr);
          }
        }
      }
      add(frame);
    }
    return result;
  }

  function prepare(graph) {
    const program = compile(graph);
    const {samples, channels, levels} = program.motion;
    const a = oscillators(program, program.steady);
    const b = oscillators(program, program.detail);
    const c = oscillators(program, program.attacks);
    const d = texture(program);
    // Measure the untrimmed sum once. Keep the same time contour and stereo
    // balance when editing a layer. Monitor the whole edited mix at the end.
    const scales = new Float64Array(samples);
    let last = 0, gain = 0;
    for (let start = 0, j = 0; start < samples; start += 32, j += 2) {
      const end = Math.min(start+32,samples), center = (start+end)/2;
      let power = 0;
      for (let ch = 0; ch < channels; ch++) {
        for (let i = start; i < end; i++) power += (a[ch][i]+b[ch][i]+c[ch][i]+d[ch][i])**2;
      }
      const rms = Math.sqrt(power/(channels*(end-start)));
      const q = 64*digit(levels,j)+digit(levels,j+1);
      check(q <= 511);
      const attack = Math.min(1, center*1000/(rate*program.attack));
      const target = amplitudes[q]*(.3+.7*attack);
      const next = Math.min(8, target/(rms+1e-11));
      if (!start) gain = next;
      for (let i = Math.ceil(last); i < center; i++) {
        scales[i] = gain+(next-gain)*(i-last)/(center-last);
      }
      last = center;
      gain = next;
    }
    scales.fill(gain, Math.ceil(last));
    function combine(detail, noise, attacks) {
      return a.map((tones,ch) => {
        const result = new Float32Array(samples);
        for (let i = 0; i < samples; i++) {
          result[i] = scales[i]*(program.steady.gain*tones[i] +
            detail*program.detail.gain*b[ch][i]+attacks*program.attacks.gain*c[ch][i]+
            noise*program.texture.gain*d[ch][i]);
        }
        return result;
      });
    }
    const full = combine(1,1,1);
    const nominal = dsp.level(full);
    return {full, nominal, combine, reference:program.reference};
  }

  function render(prepared, deviceRate, ratio = 1, noise = 1, detail = 1, attacks = 1) {
    bounded(deviceRate, 8000, 192000);
    bounded(noise, 0, 1);
    bounded(detail, 0, 1);
    bounded(attacks, 0, 1);
    if (!Number.isFinite(ratio) || ratio < .25 || ratio > 4) {
      throw RangeError('Choose ¼ to 4 times the reference frequency, or use the modal probe.');
    }
    const {full, nominal, combine} = prepared;
    const source = noise === 1 && detail === 1 && attacks === 1 ? full : combine(detail,noise,attacks);
    const step = rate*ratio/deviceRate;
    const frames = Math.min(Math.floor(4*deviceRate), Math.round(full[0].length/step));
    const span = Math.min(full[0].length, Math.ceil(frames*step));
    const start = dsp.focusStart(source, span, rate);
    const result = source.map(channel => dsp.resample(channel, step, frames, start));
    return dsp.monitor(result, deviceRate, source === full ? nominal : dsp.level(source));
  }

  // Decode a single time slice for inspection using the renderer's own graph
  // traversal, field widths, units and timing. Never synthesize or fetch audio.
  function readLayer(graph, id) {
    const end = graph.nodes.find(node => node.id === graph.outputs.voice);
    const key = Object.keys(end.inputs).find(k => end.inputs[k] === id);
    if (!['steady','detail','attacks','texture','motion'].includes(key)) return null;
    const program = compile(graph);
    const {channels, levels, samples} = program.motion;
    const {rows, size} = program[key];
    const contour = key === 'motion';
    const count = contour ? levels.length/2 : rows.length;
    // Skip gaps when stepping between attacks. Pre-roll and tail windows
    // overlap the signal even when their centers lie outside the interval.
    const indices = Array.from({length:count},(_,i)=>i).filter(i => key !== 'attacks' || rows[i]);
    function center(i) {
      const k = indices[i];
      return contour ? (k*32+Math.min(samples,k*32+32))/2/rate : (k-1)*size/(4*rate);
    }
    function nearest(seconds) {
      let best = 0;
      for (let i = 1; i < indices.length; i++) {
        if (Math.abs(center(i)-seconds) < Math.abs(center(best)-seconds)) best = i;
      }
      return best;
    }
    const level = q => q === 511 ? null : -q/4;
    function at(i) {
      check(Number.isInteger(i) && i >= 0 && i < indices.length);
      const k = indices[i];
      if (contour) {
        const q = 64*digit(levels,2*k) + digit(levels,2*k+1);
        check(q <= 511);
        const ramp = .3+.7*Math.min(1,center(i)*1000/program.attack);
        return [{start:k*32, end:Math.min(samples,k*32+32), db:level(q), rms:amplitudes[q]*ramp}];
      }
      const row = rows[k];
      if (key === 'texture') {
        const power = q => q === 63 ? null : -1.5*q;
        return bands.slice(0,-1).map((first, band) => ({
          low:first*rate/size, high:bands[band+1]*rate/size,
          db:Array.from({length:channels}, (_,c) => power(digit(row,band+c*48))),
          coherence:channels === 2 ? (digit(row,band+96)-31)/31 : null
        }));
      }
      const stride = 3+3*channels;
      check(row.length%stride === 0);
      const values = [];
      for (let j = 0; j < row.length; j += stride) {
        const controls = Array.from({length:channels}, (_,c) => {
          const v = field(row,j+3+3*c);
          return {db:level(v >> 9), degrees:360*(v & 511)/512};
        });
        values.push({hz:field(row,j)/10, controls});
      }
      return values;
    }
    return {key, channels, count:indices.length, center, nearest, at};
  }

  return {compile, prepare, render, authored, readLayer};
})(typeof module !== 'undefined' ? require('./dsp.js') : VibesDSP);

if (typeof module !== 'undefined') module.exports = NativeSound;
