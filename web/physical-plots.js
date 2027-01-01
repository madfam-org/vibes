// SPDX-License-Identifier: AGPL-3.0-only
// Every curve shares one sample clock. Only the vertical drawing scale is magnified.
const PhysicalPlots = (() => {
  const purple = '#58326f', green = '#1b5322', ink = '#111', gold = '#eebc15';
  function plot(el) {
    const w = el.clientWidth, h = el.clientHeight, ratio = Math.min(3, window.devicePixelRatio || 1);
    const width = Math.round(w*ratio), height = Math.round(h*ratio);
    if (el.width !== width || el.height !== height) {el.width = width; el.height = height;}
    const g = el.getContext('2d');
    g.setTransform(ratio,0,0,ratio,0,0);
    g.clearRect(0,0,w,h);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    return {g,w,h};
  }

  function line(g, a, b, x, y, colour, stroke = 1) {
    g.beginPath();
    g.moveTo(a,b);
    g.lineTo(x,y);
    g.strokeStyle = colour;
    g.lineWidth = stroke;
    g.stroke();
  }

  function point(g, x, y, r) {
    g.beginPath();
    g.arc(x,y,r,0,2*Math.PI);
    g.fillStyle = gold;
    g.fill();
    g.lineWidth = 1.8;
    g.strokeStyle = ink;
    g.stroke();
  }

  function shape(view,contact) {
    const {g,w,h} = plot(ui.pShape), y = h/2;
    const p = view.points, n = p.length, inset = Math.min(w*0.055,38);
    const beyond = w - inset, span = beyond - inset;
    const along = view.kind === 'bore' && view.profile?.length === n && view.mm > 0
      ? i => view.profile[i][0]/view.mm : i => i/Math.max(1,n-1);
    const x = i => inset + span*along(i);
    line(g,inset,y,beyond,y,green,1.1);
    const scale = y*0.86/Math.max(1,Math.abs(Math.min(...p)),Math.max(...p));
    if (n === 1) {
      const value = y-p[0]*scale;
      line(g,w/2,y,w/2,value,purple,6);
      point(g,w/2,value,7);
      return;
    }
    const curve = new Path2D();
    let largest = 0;
    for (let i = 0; i < n; i++) {
      if (Math.abs(p[i]) > Math.abs(p[largest])) largest = i;
      curve.lineTo(x(i),y-p[i]*scale);
    }
    g.lineWidth = 3.3;
    g.strokeStyle = purple;
    g.stroke(curve);
    curve.lineTo(beyond,y);
    curve.lineTo(inset,y);
    curve.closePath();
    g.fillStyle = '#58326f24';
    g.fill(curve);
    if (view.kind === 'wire') {
      for (const at of [inset,beyond]) line(g,at,y-11,at,y+11,ink,3.5);
    }
    if (contact != null) {
      // The applied point is fixed to the element, independent of the
      // magnified excursion. A triangle distinguishes it from the peak.
      const at = inset + span*contact;
      g.save();
      g.setLineDash([4,4]);
      line(g,at,14,at,h-7,ink,1.5);
      g.restore();
      g.fillStyle = ink;
      g.beginPath();
      g.moveTo(at-7,3);
      g.lineTo(at+7,3);
      g.lineTo(at,14);
      g.fill();
    }
    point(g,x(largest),y-p[largest]*scale,5);
  }

  function contactPosition(voice,span) {
    if (ui.pContactControl.hidden) return null;
    const passive = span.kind === 'strand' || voice.net.systems[span.source].colour === 'jingle';
    const point = span.source === voice.ids[0] || (span.kind === 'wire' && fixedContact(voice.c.technique) != null)
      ? voice.contact : span.contact;
    const origin = {wire:'the start of the vibrating string',head:'the centre',ray:'the centre',bar:'the left end'}[span.kind];
    const limited = span.source === voice.ids[0] && voice.c.contact != null &&
      Math.abs(voice.c.contact - point) > 0.00005 && fixedContact(voice.c.technique) == null;
    const message = (limited ? 'Applied at '+Number((point*100).toFixed(2))+'%. ' : '')+
      (passive ? 'This element responds indirectly to the strike.'
      : origin && span.mm > 0 ? 'The triangle marks contact '+Number((point*span.mm).toFixed(2))+' mm from '+origin+'.'
      : 'The triangle marks contact at '+Number((point*100).toFixed(2))+'% of the model profile.');
    if (ui.pPointHelp.textContent !== message) ui.pPointHelp.textContent = message;
    return passive ? null : point;
  }

  function pressure(take, frame, hz) {
    const {g,w,h} = plot(ui.pWave), y = h/2;
    line(g,0,y,w,y,'#bcb5bf');
    const channel = take.channels?.[0] || take.prefix;
    if (!channel || frame >= channel.length) {
      ui.pPeak.textContent = 'Rendering…';
      ui.pFrom.textContent = ui.pTo.textContent = ui.pSpan.textContent = '';
      return;
    }
    const {rate} = take.voice.c;
    const span = Math.min(rate/10,Math.max(Math.round(rate*0.004),Math.round(rate*4/hz)));
    const centre = Math.max(span/2, Math.min(channel.length-1-span/2,frame));
    const start = centre-span/2, n = Math.max(2,w);
    const {mean,low,high,valid,peak} = take.api.trace(channel,centre,span,n);
    const s = (y-6)/Math.max(take.peak,0.001);
    const path = new Path2D();
    for (let i=0; i<n; i++) {
      if (!valid[i]) continue;
      path.lineTo(i,y-mean[i]*s);
      if ((high[i]-low[i])*s > 0.7) {
        path.moveTo(i,y-low[i]*s);
        path.lineTo(i,y-high[i]*s);
        path.moveTo(i,y-mean[i]*s);
      }
    }
    g.strokeStyle = purple;
    g.lineWidth = 1.75;
    g.stroke(path);
    const cursor = (frame-start)/span*(w-1);
    line(g,cursor,0,cursor,h,ink);
    point(g,cursor,y-channel[frame]*s,4);
    ui.pSpan.textContent = 'Left · '+short(span*1000/rate)+' ms';
    ui.pPeak.textContent = peak ? (20*Math.log10(peak)).toFixed(1)+' dBFS peak' : 'Silence';
    ui.pFrom.textContent = (start*1000/rate).toFixed(1)+' ms';
    ui.pTo.textContent = ((start+span)*1000/rate).toFixed(1)+' ms';
  }

  // A time-domain view of the rendered samples. Keep this separate from
  // the published cross-instrument comparisons and the pressure control.
  function envelope(channel,rate) {
    const step = Math.max(1,Math.round(rate*0.005));
    const rms = new Float64Array(Math.ceil(channel.length/step));
    let top = 0;
    for (let i=0; i<rms.length; i++) {
      const start = i*step, end = Math.min(channel.length,start+step);
      let sum = 0;
      for (let j=start; j<end; j++) sum += channel[j]*channel[j];
      rms[i] = Math.sqrt(sum/(end-start));
      top = Math.max(top,rms[i]);
    }
    const first = top ? rms.findIndex(y => y >= 0.9*top) : -1;
    const at = i => Math.floor((i*step+Math.min(channel.length,(i+1)*step))/2);
    return {step,rms,top,at,mark:first < 0 ? null : at(first)};
  }

  function levelCurve(take,frame) {
    const {g,w,h} = plot(ui.pWave);
    const channel = take.channels?.[0];
    if (!channel) {
      ui.pPeak.textContent = 'Rendering…';
      ui.pFrom.textContent = ui.pTo.textContent = ui.pSpan.textContent = '';
      ui.pMark.hidden = true;
      return;
    }
    const {rate} = take.voice.c;
    const {rms,step,top,at,mark} = take.envelope ??= envelope(channel,rate);
    const x = i => 5+(w-10)*i/Math.max(1,channel.length-1);
    const y = a => h-6-(h-14)*a/(top || 1);
    if (mark != null) {
      line(g,5,y(top*0.9),w-5,y(top*0.9),'#bcb5bf');
      const label = '90% at '+short(1000*mark/rate)+' ms';
      if (ui.pMark.textContent !== label) {
        ui.pMark.textContent = label;
        ui.pMark.setAttribute('aria-label','Jump to '+label);
      }
    }
    ui.pMark.hidden = mark == null;
    const path = new Path2D();
    for (let i=0; i<rms.length; i++) path.lineTo(x(at(i)),y(rms[i]));
    g.strokeStyle = purple;
    g.lineWidth = 1.8;
    g.stroke(path);
    path.lineTo(x(at(rms.length-1)),y(0));
    path.lineTo(x(at(0)),y(0));
    path.closePath();
    g.fillStyle = '#58326f24';
    g.fill(path);
    const level = rms[Math.floor(frame/step)];
    line(g,x(frame),0,x(frame),h,ink);
    point(g,x(frame),y(level),4);
    ui.pSpan.textContent = 'Left · 5 ms RMS';
    ui.pPeak.textContent = level ? (20*Math.log10(level)).toFixed(1)+' dBFS RMS' : 'Silence';
    ui.pFrom.textContent = '0 ms';
    ui.pTo.textContent = short(channel.length*1000/rate)+' ms';
  }

  // Follow the phase derivative used by the player, including the onset
  // bend of drum heads and the delayed entrance of individual strings.
  function partialHz(take, field, wave) {
    return field.sweep ? field.sweep.hz*wave.harmonic : take.api.frequency(wave,field.time,take.voice.c);
  }

  function partials(take, field) {
    return take.voice.waves.map((wave,i) => {
      const {hz,peak,source,role} = wave;
      const instant_hz = partialHz(take,field,wave);
      // Keep the original response format for static and swept pitches.
      return {hz:field.sweep ? instant_hz : hz,instant_hz,peak,source,role,gain:field.levels[i]};
    });
  }

  function levels(take, field) {
    const {g,w,h} = plot(ui.pBands);
    const waves = take.voice.waves.map(w => partialHz(take,field,w));
    const lo = Math.min(20,...waves), hi = Math.max(20000,...waves);
    const x = hz => 3+(w-6)*Math.log(hz/lo)/Math.log(hi/lo);
    let strong = -1, loudest = 0;
    for (const hz of [100,1000,10000]) line(g,x(hz),0,x(hz),h,'#d7cfd9');
    const width = Math.min(6,Math.max(1.75,w/Math.max(60,waves.length)));
    for (let i=0; i<waves.length; i++) {
      const level = Math.abs(field.levels[i]);
      if (level > loudest) {loudest = level; strong = i;}
      const size = (h-8)*Math.max(0,Math.min(1,1+20*Math.log10(level/take.top)/76));
      if (size) line(g,x(waves[i]),h,x(waves[i]),h-size,green,width);
    }
    ui.pStrongest.textContent = strong >= 0 ? short(waves[strong])+' Hz peak' : 'No partials';
    ui.pLow.textContent = short(lo)+' Hz';
    ui.pHigh.textContent = short(hi/1000)+' kHz';
    ui.pWaves.textContent = waves.length+' partials';
  }

  // The marker reads the Hann-windowed waveform itself. Peaks in a struck
  // string or a breath can land somewhere other than the drive frequency.
  function spectrum(take, frame, drive) {
    const {g,w,h} = plot(ui.pBands);
    const ms = Number(ui.pWindow.value);
    const {low,high} = PhysicalSpectrum;
    ui.pWaves.textContent = 'dBFS · '+ms+' ms';
    ui.pLow.textContent = low+' Hz';
    ui.pHigh.textContent = high/1000+' kHz';
    if (!take.channels) {
      ui.pStrongest.textContent = 'Rendering…';
      ui.pRange.textContent = ui.pLevel.textContent = '';
      ui.pResponse.disabled = ui.pBins.disabled = true;
      ui.pFindPeak.disabled = ui.pAtDrive.disabled = true;
      return;
    }
    const rate = take.settings.rate;
    if (take.slice?.frame !== frame || take.slice.ms !== ms) {
      take.slice = PhysicalSpectrum.analyse(take.channels[0],frame,ms,rate);
    }
    const slice = take.slice;
    const {first,length,amplitudes,step,peak} = slice;
    const valid = ui.pProbe.validity.valid;
    const auto = valid && ui.pProbe.value === '';
    const cursor = !valid ? null : auto ? peak : PhysicalSpectrum.probe(slice,ui.pProbe.valueAsNumber);
    take.probe = cursor;
    ui.pResponse.disabled = ui.pBins.disabled = false;
    ui.pProbe.setAttribute('aria-invalid',String(!valid));
    ui.pRange.textContent = short(first*1000/rate)+' – '+short((first+length)*1000/rate)+' ms · 48 kHz';
    ui.pStrongest.textContent = peak ? short(peak.hz)+' Hz peak' : 'No clear peak';
    ui.pLevel.textContent = !valid ? 'Enter 20 to 20,000 Hz' : !cursor ? 'No peak above −120 dBFS'
      : short(cursor.hz)+' Hz · '+(cursor.dbfs === null || cursor.dbfs < -120 ? 'below −120' : cursor.dbfs.toFixed(2))+' dBFS';
    ui.pFindPeak.textContent = auto ? 'Hold peak' : 'Follow peak';
    ui.pFindPeak.disabled = auto && !peak;
    ui.pAtDrive.disabled = drive<low || drive>high;
    if (w<=41 || h<=12) return;
    const x = hz => 36+(w-41)*Math.log(hz/low)/Math.log(high/low);
    const y = db => h-5-(h-12)*Math.max(0,Math.min(1,1+(db ?? -120)/120));
    for (const hz of [100,1000,10000]) line(g,x(hz),0,x(hz),h,'#cdc6d0');
    g.font = '500 13px Figtree,sans-serif';
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    g.fillStyle = '#49414e';
    for (const db of [-30,-60,-90]) {
      line(g,32,y(db),w-5,y(db),'#e9def1');
      g.fillText('−'+Math.abs(db),26,y(db));
    }
    // Retain the largest bin per horizontal pixel so high narrow peaks
    // survive the logarithmic display. CSV export keeps every bin.
    const path = new Path2D();
    path.moveTo(x(low),y(null));
    let column = -1, maximum = 0;
    for (let i=Math.ceil(low/step); i<=Math.floor(high/step); ++i) {
      const pixel = Math.round(x(i*step));
      if (column !== pixel) {
        if (column !== -1) path.lineTo(column,y(20*Math.log10(maximum)));
        column = pixel;
        maximum = 0;
      }
      maximum = Math.max(maximum,amplitudes[i]);
    }
    path.lineTo(column,y(20*Math.log10(maximum)));
    path.lineTo(x(high),y(null));
    g.strokeStyle = green;
    g.lineWidth = 1.6;
    g.stroke(path);
    g.fillStyle = '#1b53221f';
    g.fill(path);
    if (cursor) {
      line(g,x(cursor.hz),0,x(cursor.hz),h,ink);
      point(g,x(cursor.hz),y(cursor.dbfs),4);
    }
  }

  function draw(take, frame, index) {
    const field = take.observe(frame/take.voice.c.rate);
    const span = field.span[index] || field.span[0];
    const drive = field.sweep?.hz ?? take.voice.f0;
    if (field.sweep) {
      const {fromMm,toMm,distanceMm} = field.sweep;
      const ports = take.voice.net.ports;
      const far = ports[0].controls.distance_mm;
      const range = far-ports[ports.length-1].controls.distance_mm;
      ui.pGap.value = distanceMm.toFixed(2)+' mm · '+drive.toFixed(2)+' Hz';
      const points = ui.pClearance.children;
      [fromMm,toMm,distanceMm].forEach((mm,i) => {
        points[i].style.left = 100*(far-mm)/range+'%';
      });
      if (ui.pValues.open) PhysicalNodes.measurements(take,index,field);
    }
    shape(span,contactPosition(take.voice,span));
    if (take.showEnvelope) levelCurve(take,frame);
    else pressure(take, frame, drive);
    if (take.spectrum) spectrum(take,frame,drive);
    else {
      ui.pResponse.disabled = false;
      levels(take, field);
    }
    ui.pMoment.value = (frame*1000/take.voice.c.rate).toFixed(3)+' ms';
    ui.pFrame.setAttribute('aria-valuetext',ui.pMoment.value);
    ui.pQuantity.textContent = 'Relative '+span.quantity;
    ui.pComponent.textContent = (span.modes === 1 ? '1 mode' : span.modes+' modes')+' · '+short(field.sweep?.hz ?? span.hz)+' Hz';
    ui.pLength.textContent = span.mm ? short(span.mm)+' mm'
      : span.kind === 'voltage' ? 'One electrical period' : 'Single cavity';
  }

  function connections() {
    if (ui.physical.hidden || !ui.pNodes.firstElementChild) return;
    const [canvas,before,selected,after] = ui.pNodes.children;
    const {g,w,h} = plot(canvas);
    if (!w || !h) return;
    const box = canvas.getBoundingClientRect();
    const vertical = getComputedStyle(ui.pNodes).gridTemplateColumns.split(' ').length === 1;
    const anchor = (el, end) => {
      const rect = el.getBoundingClientRect(), t = end ? 1 : 0;
      return [rect.left-box.left+rect.width*(vertical ? 0.5 : t),
        rect.top-box.top+rect.height*(vertical ? t : 0.5)];
    };
    g.strokeStyle = g.fillStyle = ink;
    g.lineWidth = 1.75;
    function arrow(x,y,dx,dy) {
      const u = x-8*dx, v = y-8*dy;
      g.beginPath(); g.moveTo(x,y);
      g.lineTo(u-4*dy,v+4*dx);
      g.lineTo(u+4*dy,v-4*dx);
      g.fill();
    }
    function link(inlet, outlet) {
      const [a,b] = anchor(inlet,true), [x,y] = anchor(outlet,false);
      const m = (a+x)/2, n = (b+y)/2;
      g.beginPath(); g.moveTo(a,b);
      if (vertical) g.bezierCurveTo(a,n,x,n,x,y);
      else g.bezierCurveTo(m,b,m,y,x,y);
      g.stroke();
      if (vertical) arrow(x,y,0,1);
      else arrow(x,y,1,0);
    }
    function group(block, input) {
      const centre = selected.firstElementChild;
      if (!vertical || block.children.length <= 2) {
        for (const child of block.children) input ? link(child,centre) : link(centre,child);
        return;
      }
      // A shared trunk in each outer margin keeps the inner rows unobstructed.
      const [x,y] = anchor(centre,!input);
      const bounds = block.getBoundingClientRect();
      const branch = (y+(input ? bounds.bottom : bounds.top)-box.top)/2;
      g.beginPath();
      g.moveTo(x,y); g.lineTo(x,branch);
      const heads = [];
      for (const child of block.children) {
        const r = child.getBoundingClientRect();
        const left = r.left-bounds.left < bounds.width/4;
        const edge = (left ? r.left : r.right)-box.left;
        const line = edge+(left ? -13 : 13);
        const mid = (r.top+r.bottom)/2-box.top;
        g.moveTo(x,branch); g.lineTo(line,branch); g.lineTo(line,mid); g.lineTo(edge,mid);
        if (!input) heads.push([edge,mid,left ? 1 : -1,0]);
      }
      g.stroke();
      if (input) arrow(x,y,0,1);
      else for (const head of heads) arrow(...head);
    }
    group(before,true);
    group(after,false);
  }
  function comparison({reference,model}) {
    const {g,w,h} = plot(ui.pTakePlot);
    const x = ms => 34+(w-60)*ms/820;
    const y = db => 12+(h-42)*(-db/60);
    g.font = '500 13px Figtree,sans-serif';
    g.fillStyle = '#49414e';
    g.textBaseline = 'middle';
    g.textAlign = 'right';
    for (const db of [0,-20,-40,-60]) {
      line(g,x(0),y(db),x(820),y(db),'#cdc6d0');
      g.fillText(db || '0 dB',x(0)-6,y(db));
    }
    g.textAlign = 'center';
    for (const ms of (w<375 ? [0,400,820] : [0,200,400,600,820])) {
      g.fillText(ms===820 ? '820 ms' : ms,x(ms),h-11);
    }
    for (const [v,colour,dash] of [[reference,purple,[]],[model,green,[6,5]]]) {
      g.beginPath();
      g.strokeStyle = colour;
      g.lineWidth = 2;
      g.setLineDash(dash);
      v.envelope_db.forEach((db,i) => g.lineTo(x(2.5+5*i),y(db)));
      g.stroke();
    }
    g.setLineDash([]);
  }

  return {draw, connections, envelope, comparison, partials};
})();
