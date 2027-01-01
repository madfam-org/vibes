// SPDX-License-Identifier: AGPL-3.0-only
// A file URL can only change its fragment. Keep its position and node there
// so bookmarks and Back also work when the lab has no server.
const PhysicalSelection = (() => {
  const local = () => location.protocol === 'file:';
  const slug = () => location.hash.slice(1).split('?')[0];
  // WebKit limits history changes, even when they replace the same entry.
  // Keep ordinary edits synchronous. During a burst, merge the latest
  // position, node and drive in memory until the player pauses.
  const writes = [], pending = new Map();
  let serial = Date.now();
  const entry = () => history.state?.vibesEntry;
  function draft() {
    const item = pending.get(entry());
    return item?.from === location.href ? item : null;
  }
  function read() {
    const url = draft()?.url ?? location;
    return new URLSearchParams(local() ? url.hash.split('?')[1] : url.search);
  }
  function later(item,ms) {
    item.timer = setTimeout(() => {if (item === draft()) flush();},ms);
  }
  function flush() {
    const item = draft();
    if (!item) return;
    const key = entry();
    if (item.timer != null) clearTimeout(item.timer);
    try {
      history.replaceState({...history.state,vibesEntry:key ?? ++serial},'',item.url);
      pending.delete(key);
      writes.push(Date.now());
    } catch (error) {
      if (error.name !== 'SecurityError') throw error;
      // The address can wait. A refused write must not leave the new
      // position playing the old voice or showing the wrong graph.
      if (item.retries++ < 2) later(item,5500);
    }
  }
  function replace(url, immediate = false) {
    const key = entry(), old = draft();
    if (url.href === (old?.url.href ?? location.href)) return;
    if (old?.timer != null) clearTimeout(old.timer);
    if (url.href === location.href) {
      pending.delete(key);
      return;
    }
    const item = {from:location.href,url,retries:0};
    pending.set(key,item);
    // Keep a separate draft for each history entry, even when a user
    // visits the same instrument twice at the same position.
    const cutoff = Date.now()-10000;
    while (writes.length && writes[0] <= cutoff) writes.shift();
    if (immediate || key == null || writes.length < 24) flush();
    else later(item,350);
  }
  globalThis.addEventListener?.('popstate',flush);
  globalThis.addEventListener?.('pagehide',flush);
  function update(fields, immediate = false) {
    const query = read();
    for (const [key,value] of Object.entries(fields)) {
      if (value == null) query.delete(key);
      else query.set(key,value);
    }
    const path = new URL(location.href);
    if (local()) path.hash = slug()+(query.size ? '?'+query : '');
    else path.search = query;
    replace(path,immediate);
  }
  function open(next) {
    if (slug() === next) return;
    flush();
    // Create the new history entry before dropping the previous model's
    // controls. The queued hashchange reads the cleaned destination.
    location.hash = next;
    if (!local()) update({port:null,node:null,air:null,signal:null,effort:null,hardness:null,mix:null,register:null,to:null,sweep:null,shift:null,fit:null,contact:null,technique:null,stroke:null},true);
  }
  return {slug, read, update, open, replace, flush};
})();

// Keep every socket addressable, including intermediate parallel junctions.
const PhysicalNodes = (() => {
  const titles = {
    drive:'Drive', excite:'Excitation', partials:'Probe tones', resonate:'Resonance',
    envelope:'Envelope', assembly_source:'Assembly', actuate:'Actuator',
    string_span:'String span', elastic_bar:'Elastic bar', tongue:'Reed', air_column:'Air column',
    membrane:'Membrane', shell:'Shell', circuit:'Circuit', parallel:'Pair', parallel8:'Junction',
    radiate:'Radiator', route:'Playing positions', voicing:'Calibration', perform:'Output'
  };
  const words = key => String(key).replaceAll('_',' ');
  const label = n => titles[n.type] || words(n.type);
  const readable = value => Number.isFinite(value) ? Number(value.toPrecision(6)).toString() : words(value);
  function describe(net, node, index, voice) {
    const effort = voice ? short(100*voice.c.velocity)+'% effort' : 'Choose a valid drive';
    const drive = voice ? short(voice.f0)+' Hz · '+effort : effort;
    const size = net.ports.length, id = node.id;
    if (index >= 0) {
      const s = net.systems[index];
      const ports = net.ports.filter(p => p.sources.includes(index));
      const role = !voice ? 'Choose a valid drive' : voice.ids.includes(index)
        ? short(s.hz*voice.c.ratio)+' Hz driven'
        : voice.waves.some(w => w.source === index) ? 'Sympathetic response' : 'Inactive at this position';
      return role+' · '+short(s.hz)+' Hz original · '+words(s.node)+' · '+words(s.law)+'. '+
        (ports.length === 1 ? ports[0].label.en : ports.length+' playing positions use this element')+'.';
    }
    switch (node.type) {
      case 'assembly_source': return net.origin.preset+' · '+net.origin.licences.join(', ')+'. The model uses dimensions from the pinned assembly.';
      case 'actuate': return words(net.actuator.kind)+' · '+effort+' · '+short(net.actuator.duration_ms)+' ms nominal contact'+
        (Number.isFinite(voice?.contact) ? ' · '+short(voice.contact)+' relative contact position.' : '.');
      case 'radiate': return 'Transfers energy from the vibrating system to its surroundings. The pressure trace includes this response.';
      case 'route': return size+' playing positions connect physical controls to one or more vibrating elements.';
      case 'parallel8': case 'parallel': return 'This junction groups '+Object.keys(node.inputs).length+' branches. Follow an input to its component.';
      case 'perform': return 'The compiled program combines the position map, radiation and voicing. The compact probe remains available for indexing.';
      case 'voicing': {
        const fitted = net.response.ids?.length;
        return fitted ? fitted+' calibration observations inform the sound. Set calibration to zero to hear the underlying model.'
          : 'This branch passes the calculated response through without a fitted correction.';
      }
      case 'drive': return drive+'. The same input feeds the compact probe and the full instrument.';
      case 'excite': return drive+'. Excites the compact reference probe. Follow the actuator to see the full model.';
      default: return id+' belongs to the compact reference probe. Previews use the full instrument program.';
    }
  }

  function setup(net, links, selected, getVoice, savedNode) {
    let initial = PhysicalSelection.read().get('node');
    const nodes = new Map(links.nodes.map(n => [n.id,n]));
    const outputs = new Map(links.nodes.map(n => [n.id,[]]));
    for (const n of links.nodes) {
      for (const [socket,key] of Object.entries(n.inputs || {})) outputs.get(key).push([socket,n.id]);
    }
    const option = id => label(nodes.get(id))+' · '+id;
    const ids = [...nodes.keys()];
    ui.pNode.replaceChildren(...ids.map(id => new Option(option(id),id)));
    ui.pCount.textContent = nodes.size+' nodes';
    function show(id, focus) {
      const node = nodes.get(id);
      ui.pNode.value = id;
      ui.pMeaning.textContent = describe(net,node,links.elements.indexOf(id),getVoice());
      // An empty node explicitly follows the sounding element, overriding
      // the fixed node embedded in a single-instrument offline file.
      const followNode = savedNode ? '' : null;
      PhysicalSelection.update({node:id === links.elements[selected()] ? followNode : id});
      function socket(n, text, here) {
        const el = element(here ? 'div' : 'button','socket',label(n));
        el.append(element('span','',text));
        if (!Object.keys(n.inputs || {}).length) el.dataset.input = 'true';
        if (here) el.setAttribute('aria-current','true');
        else {
          el.type = 'button';
          el.title = n.id;
          el.setAttribute('aria-label',label(n)+', '+n.id+', '+text);
          el.onclick = () => show(n.id,true);
        }
        return el;
      }
      function group(list, side) {
        const block = element('div','','');
        for (const [name,key] of list.slice(0,8)) {
          block.append(socket(nodes.get(key),side+' · '+words(name),false));
        }
        if (list.length > 8) {
          const more = element('select','','');
          const title = (list.length-8)+' more connections';
          more.setAttribute('aria-label',title);
          more.append(new Option(title,''), ...list.slice(8).map(([,id]) => new Option(option(id),id)));
          more.onchange = () => {if (more.value) show(more.value,true);};
          block.append(more);
        }
        return block;
      }
      const current = element('div','',''), centre = socket(node,id,true);
      centre.tabIndex = -1;
      current.append(centre);
      const edges = element('canvas','','');
      edges.setAttribute('aria-hidden','true');
      ui.pNodes.replaceChildren(edges,group(Object.entries(node.inputs || {}),'In'),current,group(outputs.get(id),'Out'));
      PhysicalPlots.connections();
      if (focus) {
        centre.focus({preventScroll:true});
        centre.scrollIntoView({block:'nearest',behavior:'instant'});
      }
    }
    ui.pNode.onchange = () => show(ui.pNode.value,false);
    const follow = (preserve = false) => {
      const keep = preserve === true ? ui.pNode.value : initial;
      initial = null;
      show(nodes.has(keep) ? keep : links.elements[selected()],false);
    };
    ui.pFollow.onclick = follow;
    return follow;
  }

  function measurements(take, index, field) {
    const voice = take.voice;
    const sys = voice.net.systems[voice.ids[index]];
    const instant = take.settings?.sweep && (field || take.observe(ui.pFrame.valueAsNumber/voice.c.rate));
    const hand = instant?.sweep;
    const attributes = hand ? {
      current_gap_mm:hand.distanceMm,current_hz:hand.hz,distance_covered_percent:hand.progress*100,
      start_gap_mm:hand.fromMm,end_gap_mm:hand.toMm,sweep_ms:hand.ms,
      ...Object.fromEntries(Object.entries(sys.attributes).filter(([k]) => k !== 'distance_mm').map(([k,v]) => ['start_'+k,v])),
    } : sys.attributes;
    const rows = Object.entries(attributes).map(([key,value]) => {
      const p = element('p','','');
      p.append(element('span','',words(key)), element('strong','',readable(value)));
      return p;
    });
    ui.pNumbers.replaceChildren(...rows);
    ui.pGainHeading.textContent = hand ? 'Current gain' : 'Peak gain';
    ui.pModes.replaceChildren(...voice.waves.map((wave,i) => {
      const row = document.createElement('tr');
      const gain = hand ? instant.levels[i] : wave.peak;
      for (const value of [short(hand ? hand.hz*wave.harmonic : wave.hz),readable(gain),words(wave.role || 'source')]) {
        row.append(element('td','',value));
      }
      return row;
    }));
  }

  function comparison(study, root) {
    const {median,alternate,comparisons,positions,pitch_review:review} = study;
    const notes = study.sources === 1 && comparisons > 1
      ? comparisons+' attacks from one recording at '+positions+' positions. '
      : comparisons+' recordings at '+positions+' positions. ';
    const excluded = [
      study.unmatched ? study.unmatched+' without a matching position' : '',
      study.clipped ? study.clipped+' with clipping' : '',
    ].filter(Boolean);
    ui.pScores.append(element('p','',notes+
      'Level and spectrum use the first '+study.window_ms+' ms after onset. '+
      (study.lossy ? 'The references are MP3 previews. ' : '')+
      (review ? review+' need a pitch check. ' : '')+
      (excluded.length ? 'We excluded '+excluded.join(' and ')+'. ' : '')+
      'These examples sit outside the held-out benchmark.'));
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    const labels = ['Median',alternate ? '0 ms' : 'Model'];
    if (alternate) labels.push(alternate.rise_ms+' ms');
    for (const text of labels) head.append(element('th','',text));
    const body = table.createTBody();
    for (const [name,key,unit] of [['Level error','level_db',' dB'],['Spectral error','bands_db',' dB'],
      ['Overlap','overlap',''],['Time to 90%','model_t90_ms',' ms']]) {
      const tr = body.insertRow();
      const heading = element('th','',name);
      heading.scope = 'row';
      tr.append(heading);
      for (const m of alternate ? [median,alternate.median] : [median]) {
        const cell = tr.insertCell();
        cell.className = 'measure';
        cell.textContent = formatScore(m[key],unit);
        if (study.paths?.saw) {
          cell.dataset.score = key;
          cell.dataset.unit = unit;
        }
      }
    }
    ui.pScores.append(table,element('p','',
      'The recordings took a median of '+median.source_t90_ms+' ms to reach 90% of peak level. '+
      (alternate ? 'We used these takes to choose the slower rise. ' : '')+
      'Lower errors and higher overlap indicate a closer match. These results use fixed settings.'));
    if (study.paths?.saw) ui.pScores.append(element('p','p-balance-note',''));
    let example;
    if (alternate) {
      example = element('button','','');
      example.type = 'button';
      ui.pScores.append(example);
    }
    const link = element('a','','Compare the sources');
    link.href = root+'/docs/instruments/bench/'+(study.study ?? 'observations');
    ui.pScores.append(link);
    return example;
  }

  function research(row, player) {
    const {omission,strikes} = row.evidence ?? {};
    ui.pResearch.replaceChildren();
    function section(label, name, path) {
      const details = document.createElement('details');
      const link = element('a','',name);
      link.href = player+'/docs/instruments/bench/'+path;
      details.append(element('summary','',label),link);
      ui.pResearch.append(details);
      return (...nodes) => link.before(...nodes);
    }
    function results(stats, first, left, right) {
      const table = document.createElement('table');
      const head = table.createTHead().insertRow();
      for (const label of ['Median',left,right]) {
        const th = element('th','',label);
        th.scope = 'col';
        head.append(th);
      }
      const body = table.createTBody();
      for (const [label,key] of [['Spectral error','bands_db'],['Level error','level_db'],['Overlap','overlap']]) {
        const tr = body.insertRow();
        const th = element('th','',label);
        th.scope = 'row';
        tr.append(th);
        for (const tag of [first,'current']) {
          tr.insertCell().textContent = key === 'overlap' ? stats[key][tag].toFixed(3) : stats[key][tag].toFixed(2)+' dB';
        }
      }
      return table;
    }
    if (row.moving_range) {
      const range = row.moving_range;
      const add = section('Recorded theremin range','Method and CC0 credits','aerial');
      add(element('p','',range.creator+' shared '+range.files+' CC0 sound effects with '+range.regions+
        ' moving tones. We estimated pitch in 250 ms windows.'),
        element('p','',range.in_range+' of '+range.windows+' estimates fell within this model’s range of '+
          range.limits_hz.map(short).join(' to ')+' Hz. '+range.below+' fell below and '+range.above+' above.'),
        element('p','', 'The strongest peak differed by more than half a semitone in '+
          (range.windows-range.within_50c_of_peak)+' windows. The recordings have no hand measurements, '+
          'so these counts describe pitch coverage alone.'));
    }
    if (omission?.matched) {
      const kind = omission.pitched ? 'pitch' : 'take group';
      const add = section('Leaving out one '+kind+' at a time','See the development checks','transfer');
      const {matched,observations,matched_groups:groups,improved,update} = omission;
      const unit = omission.pitched ? groups === 1 ? 'pitch' : 'pitches' : 'take group'+(groups === 1 ? '' : 's');
      add(element('p','',matched+' of '+observations+' calibration recordings matched a position. '+
        'We left each '+kind+' out before testing it. Across '+groups+' '+unit+
        ', refitting reduced spectral error on '+improved+' of '+matched+' recordings.'),
        results(omission,'base','Model','Refitted'));
      if (update.improved || update.worse) {
        const link = element('a','','Compare effort levels and signal paths');
        link.href = player+'/docs/instruments/bench/transfer/effort';
        add(element('p','','We used these tests to choose the effort levels for the fit. '+
          'Against the previous release, spectral error fell on '+update.improved+
          ' recordings, rose on '+update.worse+' and stayed the same on '+update.ties+'.'),link);
      }
    }
    if (strikes) {
      const add = section('Testing the decay on new recordings','See individual strikes and credits','strikes');
      const {early,full,total,status} = strikes;
      add(element('p','','We fixed the decay before analysing these '+total+' additional strikes. '+
        'Both players used the same position and effort for each strike.'));
      if (status['ambiguous-register'] || status.outside) {
        const excluded = [];
        if (status['ambiguous-register']) excluded.push(status['ambiguous-register']+' with an uncertain octave');
        if (status.outside) excluded.push(status.outside+' outside the instrument’s range');
        add(element('p','','We excluded '+excluded.join(' and ')+'.'));
      }
      if (early.pairs) {
        const allWorse = !early.bands_db.improved && !early.bands_db.ties;
        const source = row.slug === 'marimba' ? 'bamboo marimba strikes' : 'matched strikes';
        const summary = allWorse ? 'rose for all '+early.pairs+' '+source :
          'fell on '+early.bands_db.improved+' of '+early.pairs+' '+source;
        add(element('p','','Through 210 ms, spectral error '+summary+'.'),
          results(early,'previous','Earlier','Revised'));
      } else {
        add(element('p','','No strike met both the position and duration requirements.'));
      }
      if (full.pairs) {
        const allWorse = !full.bands_db.improved && !full.bands_db.ties;
        const selection = full.pairs < early.pairs ? 'Only '+full.pairs+' strikes lasted long enough for the 740 ms test. ' : '';
        const result = allWorse ? 'Spectral error rose for all '+full.pairs+' through 740 ms.' :
          'Through 740 ms, spectral error fell on '+full.bands_db.improved+' of '+full.pairs+' strikes.';
        add(element('p','',selection+result),results(full,'previous','Earlier','Revised'));
      }
      if (early.disagreements) {
        const n = early.disagreements;
        add(element('p','','We kept '+n+' comparison'+(n === 1 ? '' : 's')+
          ' where the strongest recorded frequency differs from the label by more than two semitones.'));
      }
    }
  }

  function positions(row, net) {
    const keys = Object.keys(row.evidence?.positions ?? {}).map(Number).sort((a,b) => a-b);
    ui.pWhere.hidden = !keys.length;
    ui.pStep.hidden = keys.length < 2;
    ui.pCompared.replaceChildren();
    if (!keys.length) return;
    ui.pCoverage.textContent = 'Positions with comparisons · '+keys.length+' of '+row.ports;
    const placeholder = new Option('Choose a compared position','');
    placeholder.disabled = true;
    ui.pCompared.append(placeholder,...keys.map(i => new Option(net.ports[i].label.en,i)));
  }

  function balance(study) {
    if (!study?.paths?.saw) return null;
    const key = ui.pMix.value === '0' ? 'saw' : ui.pMix.value === '100' ? 'pulse' : '';
    const label = key === 'saw' ? 'Saw' : key === 'pulse' ? 'Pulse' : 'Equal mix';
    // An untested balance has no measured error. Keep an explicit, fixed comparator.
    const custom = !key && ui.pMix.value !== '50';
    const values = study.paths[key] ?? study.median;
    ui.pScores.querySelector('thead th:last-child').textContent = label;
    for (const cell of ui.pScores.querySelectorAll('[data-score]')) {
      cell.textContent = formatScore(values[cell.dataset.score],cell.dataset.unit);
    }
    ui.pScores.querySelector('.p-balance-note').textContent = custom
      ? 'This mix has no comparison. The table shows the tested 50% pulse setting.'
      : 'The reference is a saw patch. Choose Saw, Both or Pulse to compare the same four recordings.';
    return {key,label,custom};
  }

  function reference(credit, mix) {
    const line = element('p','p-reference','');
    const editor = credit.editor ? ' · edited by '+credit.editor : '';
    const title = credit.creator === 'modularsamples' ? 'Richard Taylor (Modular Samples)' : credit.creator;
    const cut = credit.segment ? ' · Attack '+credit.segment : '';
    const source = element('a','',title+editor+cut+' · CC0');
    source.href = credit.page;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    source.title = credit.label;
    source.setAttribute('aria-label',source.textContent+' · '+credit.label+' (opens in a new tab)');
    const format = credit.encoding === 'MPEG_LAYER_III' ? 'MP3 preview' : credit.encoding.replace('PCM_','PCM ')+'-bit';
    const rise = credit.paths?.[mix?.key]?.model_t90_ms ?? credit.model_t90_ms;
    const timing = 'Time to 90% · Recording '+credit.source_t90_ms+' ms · Model '+rise+' ms';
    const window = 'Peak measured over '+credit.rise_window_ms+' ms in 5 ms steps.';
    line.append(source,element('span','',format+' · '+credit.effort+'% effort'+
      (credit.review ? ' · Check pitch' : '')),element('span','',timing),element('span','',window));
    return line;
  }

  function formatScore(value,unit) {
    return value.toFixed(unit === ' ms' ? 1 : unit ? 2 : 3)+unit;
  }

  function positionEvidence(row, net, port, path) {
    const mix = balance(row.comparison);
    const credits = row.evidence?.references?.[port] ?? [];
    const paths = row.evidence?.signals ?? row.evidence?.techniques;
    const totals = row.evidence?.positions?.[port];
    const scores = paths ? paths[path]?.positions[port] : path === 'main' ? totals : null;
    ui.pCompared.value = totals ? String(port) : '';
    ui.pContactScores.replaceChildren();
    const label = net.ports[port].label.en+' · '+ui.pPath.selectedOptions[0].text;
    const other = totals ? [...ui.pPath.options].filter(o => o.value !== ui.pPath.value &&
      (paths ? paths[o.value]?.positions[port] : o.value === 'main')).map(o => o.text) : [];
    const available = other.length ? ' Also tested here: '+other.join(', ')+'.' : '';
    if (!scores) {
      ui.pHere.textContent = 'No comparison for '+label+'.'+(other.length ? ' Tested here: '+other.join(', ')+'.' : '');
      return;
    }
    ui.pHere.textContent = label+' · '+(mix?.custom ? 'Showing the tested equal mix. ' : '')+
      'Median results at the original test settings.'+
      (row.slug === 'reed-organ' ? ' These comparisons use both reed registers.' : '')+available;
    const leftOut = row.evidence.omission?.pitched ? 'Pitch left out' : 'Take group left out';
    const studies = [['balanced','Reserved · current'],['reserved',scores.balanced ? 'Reserved · earlier' : 'Reserved'],
      ['omitted',leftOut],['exploratory','Exploratory'],
      ['strikes','First 210 ms'],['longer','First 740 ms']];
    for (const [key,source] of studies) {
      const result = scores[key];
      if (!result) continue;
      const trial = key === 'exploratory';
      const record = (trial && credits[0]?.paths?.[mix?.key]) || result;
      const n = result.count;
      const context = trial ? (mix ? ' · '+mix.label : '')+' · '+row.comparison.window_ms+' ms' : '';
      const kind = trial && credits[0]?.segment ? 'attack' : 'recording';
      const heading = element('strong','',source+context+' · '+n+' '+kind+(n === 1 ? '' : 's'));
      const list = document.createElement('dl');
      list.setAttribute('aria-label',heading.textContent);
      for (const [name,field] of [['Spectral error','bands_db'],['Level error','level_db'],['Overlap','overlap']]) {
        const pair = document.createElement('div');
        const value = field === 'overlap' ? record[field].toFixed(3) : record[field].toFixed(2)+' dB';
        pair.append(element('dt','',name),element('dd','',value));
        list.append(pair);
      }
      ui.pContactScores.append(heading,list);
      if (trial) {
        for (const credit of credits) ui.pContactScores.append(reference(credit,mix));
      }
    }
    if (scores.strikes && scores.longer) {
      ui.pContactScores.append(element('p','','The longer test reuses strikes from the shorter test. Only recordings long enough for each window are included.'));
    }
  }

  function evidence(row, net, player) {
    positions(row, net);
    research(row, player);
    const relation = {direct:'the same kind of instrument',components:'individual components',related:'a related instrument'};
    const fitted = row.observations
      ? 'Calibration uses '+row.observations+' observations of '+(relation[row.calibration] || 'documented sources')+'.'
      : 'This instrument uses the physical model alone.';
    const signal = row.evidence?.signals
      ? ' The totals below include both signal paths. The same notes were recorded directly and processed through a clean amp.'
      : '';
    ui.pFitNote.textContent = fitted+signal+' The design still needs measurements from a physical build.';
    const v = row.validation;
    ui.pScores.replaceChildren();
    if (!v && row.comparison) return comparison(row.comparison,player);
    if (!v) {
      ui.pScores.append(element('p','',row.moving_range
        ? 'The moving tones have no fixed-note comparisons. See the recorded range below.'
        : 'No independent reference comparison is available for this model.'));
      return;
    }
    const replay = row.balance;
    const cases = v.replay
      ? 'We compared the model with '+v.pairs+' reserved recording'+(v.pairs === 1 ? '' : 's')+' again, with calibration off and on.'
      : v.pairs+' held-out comparison'+(v.pairs === 1 ? '' : 's')+'. Results use fixed settings.';
    ui.pScores.append(element('p','',cases));
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    for (const text of ['Median','Model',replay ? 'Current fit' : 'Reference fit']) {
      const th = element('th','',text);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    for (const [name,metric,units] of [['Spectral error','bands_db',' dB'],['Level error','level_db',' dB'],['Overlap','overlap','']]) {
      const tr = body.insertRow();
      const th = element('th','',name);
      th.scope = 'row';
      tr.append(th);
      for (const value of [v[metric].base,replay ? replay[metric].median_after : v[metric].fit]) {
        tr.insertCell().textContent = value.toFixed(units ? 2 : 3)+units;
      }
    }
    const link = element('a','','Evaluation details');
    link.href = player+'/docs/instruments/'+(replay ? 'bench/balance' : 'evaluation');
    const cents = replay ? replay.pitch.median_after : v.pitch_cents;
    ui.pScores.append(table,element('p','','Lower errors and higher overlap indicate a closer match. '+
      (cents == null ? '' : 'Median absolute pitch error was '+cents.toFixed(2)+' cents.')));
    if (replay) {
      const {better,worse,equal} = replay.bands_db;
      ui.pScores.append(element('p','','Compared with the earlier fit, spectral error fell in '+better+
        ' comparisons, rose in '+worse+' and stayed the same in '+equal+'. Both runs used the same recordings.'));
    }
    ui.pScores.append(link);
    if (v.replay && row.development) {
      const {bands_db:bands,matched} = row.development;
      const method = element('a','','How we tested the decay');
      method.href = player+'/docs/instruments/bench/mallets';
      ui.pScores.append(element('p','',
        'Changing only the decay, we compared two players with calibration on. Spectral error fell on '+
        bands.improved+' of '+matched+' matched strikes. Each pitch was left out of the fit.'),method);
    }
  }
  return {setup, measurements, evidence, positionEvidence};
})();
