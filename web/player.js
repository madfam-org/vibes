// SPDX-License-Identifier: AGPL-3.0-only
// The standalone player has no service, recording decoder or sample cache.
(() => {
  'use strict';
  const el = Object.fromEntries(Array.from(document.querySelectorAll('[id]'), e => [e.id,e]));
  const embedded = JSON.parse(el.documents.textContent);
  const number = (n,digits=3) => n.toLocaleString('en-US',{maximumFractionDigits:digits});
  const bounds = () => [el.frequency.min,el.frequency.max].map(x=>number(Number(x),5)).join('–')+' Hz';
  let current, sound, context, active, drawRequest, scheduled, serial = 0;

  function status(text = '') {
    el.message.hidden = !text;
    el.message.textContent = text;
  }

  function stop() {
    if (active) {
      active.onended = null;
      active.stop();
      active = null;
    }
    el.play.setAttribute('aria-pressed','false');
    el.play.textContent = '▶ Play graph';
    cancelAnimationFrame(drawRequest);
    drawRequest = undefined;
    if (sound) draw();
  }

  function draw(progress) {
    if (!sound?.waves) return;
    const canvas = el.wave;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth*scale), h = Math.round(canvas.clientHeight*scale);
    if (w < 1 || h < 1) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    const step = h/sound.waves.length;
    ctx.clearRect(0,0,w,h);
    for (const [index, samples] of sound.waves.entries()) {
      const center = (index+.5)*step;
      ctx.fillStyle = index ? '#58326f' : '#1b5322';
      if (!sound.envelopes[index] || sound.envelopes[index].length !== 2*w) {
        const extrema = new Float32Array(2*w);
        for (let i = 0; i < samples.length; i++) {
          const x = Math.floor(i*w/samples.length)*2;
          extrema[x] = Math.min(extrema[x],samples[i]);
          extrema[x+1] = Math.max(extrema[x+1],samples[i]);
        }
        sound.envelopes[index] = extrema;
      }
      const peaks = sound.envelopes[index], amp = step*.45/sound.peak;
      for (let x = 0; x < w; x++) {
        const low = peaks[2*x], high = peaks[2*x+1];
        ctx.fillRect(x, center-high*amp, 1, Math.max(1, (high-low)*amp));
      }
    }
    if (progress !== undefined) {
      ctx.fillStyle = '#111';
      ctx.fillRect(Math.round(progress*w),0,2*scale,h);
    }
  }
  el.wave.addEventListener('contextrestored',()=>draw());
  // Updating the canvas backing size inside ResizeObserver can trigger a
  // second layout in WebKit. Playback already redraws on its next frame.
  let resizeRequest;
  new ResizeObserver(() => {
    cancelAnimationFrame(resizeRequest);
    resizeRequest = requestAnimationFrame(() => {
      if (drawRequest === undefined) draw();
    });
  }).observe(el.wave);

  function credit(graph) {
    const p = graph.meta?.provenance, d = p?.dataset, a = p?.analysis;
    el.credit.replaceChildren();
    for (const value of [
      graph.meta?.notice,
      p && ['Calibration source', p.library, p.member, 'by', p.creator, p.licence, p.licence_url].join(' '),
      p?.url, p?.credits, p?.sha256 && 'Source SHA-256 '+p.sha256,
      a && 'Frames ['+a.start_frame+', '+a.end_frame+') at '+a.rate_hz+' Hz.',
      d && [d.title, 'by', d.creator, d.source, d.licence, d.licence_url, d.changes].join(' ')
    ]) {
      if (!value) continue;
      const line = document.createElement('p');
      line.textContent = value;
      el.credit.append(line);
    }
    el.credits.hidden = !el.credit.childElementCount;
  }

  function renderAt(program, rate, speed) {
    if (!program.response) {
      const {noise, detail, attacks} = sound.settings;
      return NativeSound.render(program,rate,speed,noise,detail,attacks);
    }
    const samples = previewSamples(program.response,program.study,rate,true);
    const gain = VibesDSP.level([samples]);
    for (let i = 0; i < samples.length; i++) samples[i] *= gain;
    return [samples];
  }

  function disable(disabled) {
    el.export.disabled = el.play.disabled = disabled;
  }

  function configure(program) {
    const fitted = !program.response;
    el.layers.hidden = !fitted;
    el.frequency.min = fitted ? Math.max(1,program.reference/4) : 1;
    el.frequency.max = fitted ? Math.min(20000,program.reference*4) : 20000;
    el.limits.textContent = bounds()+'.'+
      (fitted ? ' Pitch and speed change together. Previews last up to four seconds.' : '');
    el.editHint.textContent = (fitted
      ? 'Each slider starts at the level in this file. Save graph keeps your layer changes at the reference frequency.'
      : 'Save graph keeps the original definition.')+' Save WAV uses the current drive.';
    reset();
  }

  function reset() {
    el.frequency.value = sound.initial;
    resetLayerControls(el, sound.program.response ? null : current.graph);
    adjust(true);
  }

  function adjust(immediate = false) {
    const request = ++serial;
    clearTimeout(scheduled);
    stop();
    disable(true);
    const hz = el.frequency.valueAsNumber;
    for (const [field,out] of Object.values(layerFields)) {
      if (el[field].disabled) continue;
      el[out].value = el[field].value+'%';
      el[field].setAttribute('aria-valuetext', el[out].value);
    }
    const valid = Number.isFinite(hz) && el.frequency.validity.valid;
    el.frequency.setAttribute('aria-invalid',String(!valid));
    if (!valid) {
      el.properties.textContent = 'Enter a frequency within the graph’s range.';
      status('Choose a drive in the range '+bounds()+'.');
      return;
    }
    function render() {
      if (request !== serial) return;
      try {
        const {graph} = current;
        if (sound.program.response) {
          sound.program = NativeSound.authored(graph,{...current.drive,frequency_hz:hz});
        }
        const {program} = sound;
        const speed = program.response ? 1 : hz === sound.initial ? current.speed ?? 1 : hz/program.reference;
        const scale = key => layerTrim(graph,el,key).scale;
        sound.settings = program.response
          ? {method:'articulated', frequency_hz:hz, length_mm:program.response.length_mm}
          : {method:'sinusoidal-noise-v1', reference_hz:program.reference, speed,
              noise:scale('texture'), detail:scale('detail'), attacks:scale('attacks')};
        const waves = renderAt(program,44100,speed);
        let peak = 0;
        for (const channel of waves) for (const v of channel) peak = Math.max(peak,Math.abs(v));
        if (!(peak > 0)) throw Error();
        Object.assign(sound,{waves,peak,speed,envelopes:[]});
        const length = program.response?.length_mm;
        el.properties.textContent = graph.nodes.length+' connected nodes · '+number(hz)+' Hz drive'+
          (length ? ' · '+number(length)+' mm string' : program.response ? '' : ' · '+number(speed)+'× speed');
        el.caption.textContent = 'Graph · 44.1 kHz '+(waves.length === 2 ? 'stereo' : 'mono');
        el.duration.textContent = number(waves[0].length/44100)+' s';
        disable(false);
        status();
        draw();
      } catch {
        status('This drive cannot produce a preview. Try another frequency or reset the settings.');
      }
    }
    if (immediate) render();
    else scheduled = setTimeout(render,90);
  }

  el.frequency.oninput = () => adjust();
  for (const [field] of Object.values(layerFields)) el[field].oninput = () => adjust();
  el.reset.onclick = reset;

  function choose(item) {
    const request = ++serial;
    clearTimeout(scheduled);
    stop();
    disable(true);
    el.audition.hidden = el.credits.hidden = true;
    current = sound = null;
    el.title.textContent = item.name;
    el.properties.textContent = '';
    status('Synthesizing the graph…');
    setTimeout(() => {
      if (request !== serial) return;
      try {
        const graph = item.graph;
        const {kernel,version,units,nodes,outputs} = graph;
        const program = nodes.some(n=>n.type === 'resynthesize')
          ? NativeSound.prepare({kernel,version,units,nodes,outputs})
          : NativeSound.authored(graph,item.drive);
        sound = {program, initial:program.response?.fundamental_hz ?? (item.speed ?? 1)*program.reference};
        current = item;
        credit(graph);
        el.title.textContent = item.name;
        el.audition.hidden = false;
        el.settings.open = false;
        connectLayerPicker(el,graph);
        configure(program);
      } catch {
        el.audition.hidden = true;
        el.title.textContent = 'Could not play this graph';
        status('Choose a complete Vibes graph file with valid synthesis controls.');
      }
    },0);
  }

  el.play.onclick = async () => {
    if (active) return stop();
    const request = serial;
    el.play.disabled = true;
    try {
      context ??= new AudioContext();
      await context.resume();
      if (request !== serial) return;
      const {program, waves, speed} = sound;
      const channels = context.sampleRate === 44100 ? waves : renderAt(program,context.sampleRate,speed);
      const buffer = context.createBuffer(channels.length,channels[0].length,context.sampleRate);
      channels.forEach((ch,i)=>buffer.copyToChannel(ch,i));
      active = context.createBufferSource();
      active.buffer = buffer;
      active.connect(context.destination);
      active.onended = stop;
      const start = context.currentTime;
      active.start(start);
      status();
      el.play.textContent = '■ Stop';
      el.play.setAttribute('aria-pressed','true');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        function tick() {
          if (!active) return;
          draw((context.currentTime-start)/buffer.duration);
          drawRequest = requestAnimationFrame(tick);
        }
        tick();
      }
    } catch {
      stop();
      status('Playback is unavailable. Check your audio device and try again.');
    } finally {
      if (request === serial) el.play.disabled = false;
    }
  };

  function save(data,extension) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(data);
    link.download = (current.slug || 'sound').replace(/[^a-zA-Z0-9_-]/g,'-')+extension;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),10000);
  }
  el.save.onclick = () => {
    const graph = trimmedGraph(current,el);
    save(new Blob([JSON.stringify(graph,null,2)],{type:'application/json'}),'.graph.json');
  };
  el.export.onclick = () => {
    save(wavBlob(sound.waves,graphCredits(current,sound.settings)),'.graph.wav');
  };

  el.file.onchange = async () => {
    const file = el.file.files[0];
    el.file.value = '';
    if (!file) return;
    stop();
    const request = ++serial;
    try {
      if (file.size > 2*1024*1024) throw Error();
      const graph = JSON.parse(await file.text());
      if (request !== serial) return;
      const slug = file.name.replace(/(\.graph)?\.json$/i,'');
      const item = {graph, slug, name:slug};
      if (el.choice.options.length > embedded.length) el.choice.remove(embedded.length);
      el.choice.add(new Option(slug, String(embedded.length)));
      el.choice.selectedIndex = embedded.length;
      el.choices.hidden = !embedded.length;
      el.choice.onchange = () => choose(embedded[el.choice.selectedIndex] || item);
      choose(item);
    } catch {
      if (request === serial) status('Choose a graph JSON file up to 2 MB.');
    }
  };
  el.choice.replaceChildren(...embedded.map((item,i)=>new Option(item.name,String(i))));
  el.choice.onchange = () => choose(embedded[el.choice.selectedIndex]);
  el.choices.hidden = embedded.length < 2;
  if (embedded.length) choose(embedded[0]);
})();
