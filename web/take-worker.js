// SPDX-License-Identifier: AGPL-3.0-only
// The file is data for this worker only. No recording reaches the graph, storage or exports.
// Match the isolated-take method in sound-hyperobjects/docs/instruments/bench.
function takeMeter(dsp,spectrum) {
  const rate = 48000, maxBytes = 40*1024*1024;
  const moments = [1.5,4,8,14,22,35,52,75,105,150,210,290,400,540,740];
  const invalid = 'Choose an uncompressed mono or stereo WAV with 16, 24 or 32 bits.';
  const quiet = 'No clear sound. Choose a take with one note or impact near the start.';
  const clipped = 'The take clips. Record again with less gain.';
  const short = 'Leave at least 820 ms of sound and decay after the onset.';

  function read(bytes) {
    if (bytes.byteLength>maxBytes) throw Error('Choose a WAV up to 40 MiB.');
    const view = new DataView(bytes);
    const shortInt = i => view.getUint16(i,true), word = i => view.getUint32(i,true);
    const tag = i => String.fromCharCode(...new Uint8Array(bytes,i,4));
    if (bytes.byteLength<44 || tag(0)!=='RIFF' || tag(8)!=='WAVE') throw Error(invalid);
    const end = word(4)+8;
    if (end!==bytes.byteLength) throw Error('The WAV size is inconsistent. Export a fresh copy.');
    let fmt, start, size;
    for (let i=12; i<end;) {
      if (i+8>end) throw Error(invalid);
      const chunk = tag(i), length = word(i+4);
      i += 8;
      if (i+length>end) throw Error(invalid);
      if (chunk==='fmt ') {
        if (fmt || length<16) throw Error(invalid);
        let type = shortInt(i);
        const channels = shortInt(i+2), hz = word(i+4), stride = shortInt(i+12), bits = shortInt(i+14);
        if (type===65534) {
          // WAVE_FORMAT_EXTENSIBLE. Accept only full-width PCM or IEEE float.
          if (length<40 || shortInt(i+16)!==22 || shortInt(i+18)!==bits ||
              word(i+28)!==0x00100000 || word(i+32)!==0xaa000080 || word(i+36)!==0x719b3800) {
            throw Error(invalid);
          }
          type = word(i+24);
        }
        if (![1,2].includes(channels) || ![16,24,32].includes(bits) ||
            !(type===1 || type===3 && bits===32) || stride!==channels*bits/8 || word(i+8)!==hz*stride) {
          throw Error(invalid);
        }
        if (hz<24000 || hz>192000) throw Error('Use a sample rate from 24 to 192 kHz.');
        fmt = {channels,rate:hz,stride,bits,type};
      } else if (chunk==='data') {
        if (start) throw Error(invalid);
        start = i;
        size = length;
      }
      i += length + (length&1);
    }
    if (!fmt || !start || size%fmt.stride) throw Error(invalid);
    const {channels,rate:hz,stride,bits,type} = fmt, frames = size/stride;
    if (frames<0.9*hz || frames>30*hz) throw Error('Choose an isolated take between 0.9 and 30 seconds.');
    const sample = type===3 ? i => view.getFloat32(i,true)
      : bits===16 ? i => view.getInt16(i,true)/32768
      : bits===24 ? i => (view.getUint16(i,true)+(view.getInt8(i+2)<<16))/8388608
      : i => view.getInt32(i,true)/2147483648;
    const used = Math.min(frames,11*hz);
    const left = new Float64Array(used), mid = new Float64Array(used);
    let sm = 0, ss = 0, pm = 0, ps = 0, peak = 0, full = 0;
    for (let k=0,i=start; k<frames; k++,i+=stride) {
      const a = sample(i), b = channels===2 ? sample(i+bits/8) : a;
      if (!Number.isFinite(a) || !Number.isFinite(b)) throw Error(invalid);
      peak = Math.max(peak,Math.abs(a),Math.abs(b));
      full += (Math.abs(a)>=0.99996) + (channels===2 && Math.abs(b)>=0.99996);
      if (peak>1 || full>=3) throw Error(clipped);
      if (k>=used) continue;
      left[k] = a;
      const m = mid[k] = (a+b)*0.5, s = (a-b)*0.5;
      sm += m; ss += s; pm += m*m; ps += s*s;
    }
    const main = Math.max(0,pm/used-(sm/used)**2), side = Math.max(0,ps/used-(ss/used)**2);
    if (peak<1e-5 || main+side<1e-12) throw Error(quiet);
    const single = side>1.28**2*main;
    const flags = [];
    if (hz<44100) flags.push('Limited bandwidth.');
    if (peak>=0.999) flags.push('Near full scale.');
    if (single) flags.push('Stereo cancellation. Using the left channel.');
    if (frames>used) flags.push('Using the first 11 seconds.');
    return {
      data:single ? left : mid,
      info:{rate:hz,channels,bits,format:type===3?'float':'pcm',frames,peak_dbfs:20*Math.log10(peak),
        channel:single?'left':channels===1?'mono':'mid',flags},
    };
  }

  // Same centred, delay-compensated Kaiser low pass as the field kit. Compute
  // the non-negative half of the symmetric FIR once, then visit only its taps.
  function resample(x, hz) {
    if (hz===rate) return x;
    let a = hz, b = rate;
    while (b) [a,b] = [b,a%b];
    const up = rate/a, down = hz/a, scale = Math.max(up,down), radius = 10*scale;
    const half = new Float64Array(radius+1);
    const bessel = v => {
      let sum = 1, term = 1;
      for (let k=1; term>1e-16; ++k) {
        term *= v/(4*k*k);
        sum += term;
      }
      return sum;
    };
    let total = half[0] = bessel(25);
    for (let i=1; i<=radius; i++) {
      const t = Math.PI*i/scale;
      half[i] = Math.sin(t)/t*bessel(25*(1-(i/radius)**2));
      total += 2*half[i];
    }
    const result = new Float64Array(Math.ceil(x.length*up/down));
    for (let i=0; i<result.length; i++) {
      const t = i*down;
      let sum = 0;
      const last = Math.min(x.length-1,Math.floor((t+radius)/up));
      for (let j=Math.max(0,Math.ceil((t-radius)/up)); j<=last; j++) {
        sum += x[j]*half[Math.abs(t-j*up)];
      }
      result[i] = sum*up/total;
    }
    return result;
  }


  function prepare(signal) {
    // Second-order Butterworth high-pass, 16 Hz. Reflected 3 ms moving power
    // uses samples [i-72, i+71] and a 24-sample lead before the crossing.
    const k = Math.tan(Math.PI*16/rate);
    const b0 = 1/(1+Math.SQRT2*k+k*k), a1 = 2*(k*k-1)*b0, a2 = (1-Math.SQRT2*k+k*k)*b0;
    let u = 0, v = 0;
    const y = new Float64Array(signal.length);
    for (let i=0; i<signal.length; ++i) {
      const value = signal[i]*b0;
      const out = y[i] = value+u;
      u = v-2*value-a1*out;
      v = value-a2*out;
    }
    const power = new Float64Array(Math.min(y.length,67200));
    const square = i => y[i<0 ? -1-i : i>=y.length ? 2*y.length-1-i : i]**2;
    let total = 0, peak = 0;
    for (let j=-72; j<72; ++j) total += square(j);
    for (let i=0; i<power.length; ++i) {
      power[i] = total/144;
      if (power[i]>power[peak]) peak = i;
      total += square(i+72)-square(i-72);
    }
    const rms = Math.sqrt(power[peak]);
    if (!Number.isFinite(rms) || rms<1e-6) throw Error(quiet);
    const start = Math.max(0,power.findIndex(x => x>power[peak]*0.00055)-24);
    if (y.length-start<39360) throw Error(short);
    const aligned = y.slice(start,start+39360);
    for (let i=0; i<aligned.length; ++i) aligned[i] /= rms+1e-10;
    return {aligned,onset:start,crest:peak-start};
  }

  const plans = new Map();
  function bands(x) {
    // Split the energy of each bin between adjacent log-spaced centres.
    const n = x.length<=4096 ? 4096 : 8192;
    if (!plans.has(n)) plans.set(n,dsp.transformPlan(n));
    const real = new Float64Array(n), imag = new Float64Array(n);
    const out = new Float64Array(46);
    let energy = 0;
    for (let i=0; i<x.length; ++i) {
      const window = 0.5-0.5*Math.cos(2*Math.PI*i/(x.length-1));
      energy += window*window;
      real[i] = x[i]*window;
    }
    dsp.transform(real,imag,-1,plans.get(n));
    const step = Math.log2(19340/32.7)/45;
    let total = 0;
    for (let i=0; i<=n/2; ++i) {
      const p = real[i]**2+imag[i]**2;
      const index = Math.max(0,Math.min(45,Math.log2(Math.max(1,i*rate/n)/32.7)/step));
      const j = Math.floor(index);
      out[j] += p*(1-index+j);
      if (j<45) out[j+1] += p*(index-j);
      total += p;
    }
    // Unit amplitude vectors with the same 1e-9 RMS floor as the field kit.
    const norm = Math.max(total,1e-18*n*energy/2);
    for (let j=0; j<46; ++j) out[j] = Math.sqrt(out[j]/norm);
    return out;
  }

  const db = x => 20*Math.log10(Math.max(0.001,x));
  const rms = x => Math.sqrt(x.reduce((s,v) => s+v*v,0)/x.length);
  function features(data) {
    const {aligned,onset,crest} = prepare(data);
    const windows = moments.map(ms => {
      const count = Math.floor(Math.max(0.006,Math.min(0.16,0.68*(ms/1000)))*rate);
      const first = Math.max(0,Math.round(ms*48)-Math.floor(count/2));
      return aligned.subarray(first,first+count);
    });
    const levels = windows.map(rms), top = Math.max(...levels);
    if (top<1e-9) throw Error(quiet);
    const trace = Array.from({length:164},(_,i) => rms(aligned.subarray(i*240,i*240+240)));
    const max = Math.max(...trace);
    const stats = {onset_ms:onset/48,rise_ms:trace.findIndex(a => a>=0.9*max)*5+2.5,
      strongest_320ms_hz:spectrum.analyse(aligned,0,320).peak?.hz ?? null,
      envelope_db:trace.map(a => db(a/max))};
    return {aligned,stats,crest,levels:levels.map(x => db(x/top)),vectors:windows.map(bands)};
  }

  function compare(ref, model) {
    let active = 0, overlap = 0, shape = 0, level = 0;
    for (let i=0; i<moments.length; ++i) {
      level += (model.levels[i]-ref.levels[i])**2;
      if (ref.levels[i]<=-35) continue;
      active++;
      for (let j=0; j<46; ++j) {
        const a = ref.vectors[i][j], b = model.vectors[i][j];
        shape += (db(b)-db(a))**2;
        overlap += a*b;
      }
    }
    return {bands_db:Math.sqrt(shape/(46*active)),level_db:Math.sqrt(level/moments.length),
      overlap:Math.min(1,overlap/active),active_windows:active};
  }

  function audition(ref, model) {
    // Match RMS in the two listening copies while respecting both peak limits.
    const pair = [ref,model].map(x => Float32Array.from(x.aligned));
    const levels = pair.map(rms);
    const target = Math.min(...pair.map((x,i) => dsp.level([x])*levels[i]));
    return pair.map((x,i) => dsp.monitor([x],rate,target/levels[i])[0]);
  }

  async function analyse(bytes) {
    const {data,info} = read(bytes);
    const ref = features(resample(data,info.rate));
    if (ref.stats.onset_ms<5) info.flags.push('Less than 5 ms before onset.');
    if (ref.crest>35520) info.flags.push('Late peak. Check the start of the recording.');
    if (globalThis.crypto?.subtle) {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      info.sha256 = Array.from(hash,b => b.toString(16).padStart(2,'0')).join('');
    }
    return {ref,info};
  }

  function match(channels, take) {
    const [left,right] = channels;
    const model = features(Float32Array.from(left,(x,i) => (x+right[i])/2));
    const {ref,info} = take;
    return {metrics:compare(ref,model),reference:{...info,...ref.stats},
      model:model.stats,previews:audition(ref,model)};
  }
  return {read,resample,prepare,bands,features,compare,analyse,match};
}

if (typeof module !== 'undefined') {
  module.exports = takeMeter(require('./dsp.js'),require('./physical-spectrum.js'));
} else {
  importScripts('/dsp.js','/physical-spectrum.js');
  const meter = takeMeter(VibesDSP,PhysicalSpectrum);
  let take;
  self.onmessage = async ({data}) => {
    const {id,bytes,channels} = data;
    try {
      if (bytes) {
        take = await meter.analyse(bytes);
        self.postMessage({ready:true});
      } else {
        const result = meter.match(channels,take);
        self.postMessage({id,result},result.previews.map(x=>x.buffer));
      }
    } catch (error) {
      self.postMessage({id,error:error.message || 'Unable to compare this take.'});
    }
  };
}
