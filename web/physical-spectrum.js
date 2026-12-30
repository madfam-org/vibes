// SPDX-License-Identifier: AGPL-3.0-only
// A local, one-sided amplitude spectrum of the actual pressure trace.
// Keep this independent of the modal solver, the source ledger and Web Audio.
const PhysicalSpectrum = (() => {
  const dsp = typeof module !== 'undefined' ? require('./dsp.js') : VibesDSP;
  const low = 20, high = 20000;
  const kernels = new Map();
  function kernel(rate, ms) {
    if (rate !== 48000 || ![32,96,320].includes(ms)) throw RangeError('Unknown preview window.');
    if (kernels.has(ms)) return kernels.get(ms);
    const length = Math.round(rate*ms/1000);
    const size = 2**Math.ceil(Math.log2(length*2));
    const real = new Float64Array(size), imag = new Float64Array(size);
    const plan = dsp.transformPlan(size);
    const window = new Float64Array(length);
    let gain = 0;
    for (let i=0; i<length; ++i) {
      window[i] = 0.5-0.5*Math.cos(2*Math.PI*i/(length-1));
      gain += window[i];
    }
    const data = {length,size,real,imag,window,gain,plan};
    kernels.set(ms,data);
    return data;
  }

  function decibels(amplitude) {
    return amplitude>0 ? 20*Math.log10(amplitude) : null;
  }

  // Probe at the requested frequency instead of snapping to an FFT bin.
  function probe(slice, hz) {
    if (!Number.isFinite(hz) || hz<low || hz>high) return null;
    const {samples,rate,gain} = slice;
    const step = -2*Math.PI*hz/rate, c = Math.cos(step), s = Math.sin(step);
    let x = 1, y = 0, re = 0, im = 0;
    for (let i=0; i<samples.length; ++i) {
      re += samples[i]*x;
      im += samples[i]*y;
      const next = x*c-y*s;
      y = x*s+y*c;
      x = next;
    }
    return {hz,dbfs:decibels(2*Math.hypot(re,im)/gain)};
  }

  function analyse(channel, frame, ms, rate=48000) {
    const k = kernel(rate,ms);
    const {length,size,window,gain,plan,real,imag} = k;
    if (!Number.isSafeInteger(frame) || frame<0 || frame>=channel.length || channel.length<length) {
      throw RangeError('The complete window is unavailable.');
    }
    // Slide inwards at either end. Zero padding only samples the transform
    // more densely, never extends the recorded interval with silence.
    const first = Math.max(0,Math.min(frame-length/2,channel.length-length));
    const samples = new Float64Array(length), amplitudes = new Float64Array(size/2+1);
    let mean = 0;
    for (let i=first; i<first+length; ++i) mean += channel[i];
    mean /= length;
    if (!Number.isFinite(mean)) throw RangeError('Invalid pressure trace.');
    real.fill(0);
    imag.fill(0);
    for (let i=0; i<length; ++i) {
      real[i] = samples[i] = (channel[first+i]-mean)*window[i];
    }
    dsp.transform(real,imag,-1,plan);
    const step = rate/size;
    for (let i=0; i<amplitudes.length; ++i) {
      const scale = i===0 || i===size/2 ? 1 : 2;
      amplitudes[i] = scale*Math.sqrt(real[i]**2+imag[i]**2)/gain;
    }
    const slice = {rate,frame,ms,first,length,size,step,gain,samples,amplitudes,peak:null};
    // Reject edge slopes, silence and numerical residue. Interpolate a local
    // maximum in log magnitude, then measure its level on the same samples.
    let best = 1e-6, strongest = null;
    for (let i=Math.floor(low/step); i<=Math.ceil(high/step); ++i) {
      const a = amplitudes[i-1], b = amplitudes[i], c = amplitudes[i+1];
      if (b<=best || a>b || c>=b) continue;
      const left = Math.log(Math.max(1e-30,a)/b), right = Math.log(Math.max(1e-30,c)/b);
      const hz = (i+0.5*(left-right)/(left+right))*step;
      if (hz<low || hz>high) continue;
      strongest = hz;
      best = b;
    }
    if (strongest != null) slice.peak = probe(slice,strongest);
    return slice;
  }

  function summary(slice, cursor) {
    return {
      channel:'left',rate_hz:slice.rate,frame:slice.frame,first_frame:slice.first,
      frames:slice.length,window:'symmetric Hann',detrend:'mean',fft_size:slice.size,bin_hz:slice.step,
      band_hz:[low,high],peak:slice.peak,probe:cursor,
    };
  }

  function csv(slice) {
    const {rate,frame,first,length,size,amplitudes} = slice;
    const rows = ['channel,rate_hz,frame,first_frame,frames,window,detrend,fft_size,bin,frequency_hz,amplitude,dbfs'];
    const head = ['left',rate,frame,first,length,'symmetric Hann','mean',size].join(',');
    for (let i=0; i<amplitudes.length; ++i) {
      const a = amplitudes[i];
      rows.push([head,i,i*rate/size,a,decibels(a) ?? ''].join(','));
    }
    return rows.join('\r\n')+'\r\n';
  }
  return {analyse,probe,low,high,summary,csv};
})();

if (typeof module !== 'undefined') module.exports = PhysicalSpectrum;
