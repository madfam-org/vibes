// SPDX-License-Identifier: AGPL-3.0-only
// A file URL can only change its fragment. Keep its position and node there
// so bookmarks and Back also work when the lab has no server.
const PhysicalSelection = (() => {
  const local = () => location.protocol === 'file:';
  const slug = () => location.hash.slice(1).split('?')[0];
  const read = () => new URLSearchParams(local() ? location.hash.split('?')[1] : location.search);
  function update(fields) {
    const query = read();
    for (const [key,value] of Object.entries(fields)) {
      if (value == null) query.delete(key);
      else query.set(key,value);
    }
    const path = new URL(location.href);
    if (local()) path.hash = slug()+(query.size ? '?'+query : '');
    else path.search = query;
    if (path.href !== location.href) history.replaceState(null,'',path);
  }
  function open(next) {
    if (!local()) update({port:null,node:null,air:null});
    location.hash = next;
  }
  return {slug, read, update, open};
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

  function setup(net, links, selected, getVoice) {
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
      PhysicalSelection.update({node:id === links.elements[selected()] ? null : id});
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

  function measurements(take, index) {
    const voice = take.voice;
    const sys = voice.net.systems[voice.ids[index]];
    const rows = Object.entries(sys.attributes).map(([key,value]) => {
      const p = element('p','','');
      p.append(element('span','',words(key)), element('strong','',readable(value)));
      return p;
    });
    ui.pNumbers.replaceChildren(...rows);
    ui.pModes.replaceChildren(...voice.waves.map(wave => {
      const row = document.createElement('tr');
      for (const value of [short(wave.hz),readable(wave.peak),words(wave.role || 'source')]) {
        row.append(element('td','',value));
      }
      return row;
    }));
  }

  function comparison(study, root) {
    const {median,alternate,comparisons,positions,pitch_review:review} = study;
    const notes = comparisons+' recordings at '+positions+' positions. ';
    ui.pScores.append(element('p','',notes+
      (review ? review+' need a pitch check. ' : '')+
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
        cell.textContent = m[key].toFixed(unit === ' ms' ? 1 : unit ? 2 : 3)+unit;
      }
    }
    ui.pScores.append(table,element('p','',
      'The recordings took a median of '+median.source_t90_ms+' ms to reach 90% of peak level. '+
      (alternate ? 'We used these takes to choose the slower rise. ' : '')+
      'Lower errors and higher overlap indicate a closer match. These results use fixed settings.'));
    let example;
    if (alternate) {
      example = element('button','','');
      example.type = 'button';
      ui.pScores.append(example);
    }
    const link = element('a','','Compare the sources');
    link.href = root+'/docs/instruments/bench/observations';
    ui.pScores.append(link);
    return example;
  }

  function evidence(row, player) {
    const relation = {direct:'the same kind of instrument',components:'individual components',related:'a related instrument'};
    const fitted = row.observations
      ? 'Calibration uses '+row.observations+' observations of '+(relation[row.calibration] || 'documented sources')+'.'
      : 'This instrument uses the physical model alone.';
    ui.pFitNote.textContent = fitted+' The geometry describes a design. Measurements of a built specimen are still needed.';
    const v = row.validation;
    ui.pScores.replaceChildren();
    if (!v && row.comparison) return comparison(row.comparison,player);
    if (!v) {
      ui.pScores.append(element('p','','No independent reference comparison is available for this model.'));
      return;
    }
    const cases = v.replay
      ? 'We rechecked '+v.pairs+' recordings from the first test. The table compares this player with calibration off and on.'
      : v.pairs+' held-out comparison'+(v.pairs === 1 ? '' : 's')+'. Results use fixed settings.';
    ui.pScores.append(element('p','',cases));
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    for (const text of ['Median','Model','Fitted']) head.append(element('th','',text));
    const body = table.createTBody();
    for (const [name,metric,units] of [['Spectral error','bands_db',' dB'],['Level error','level_db',' dB'],['Overlap','overlap','']]) {
      const tr = body.insertRow();
      tr.append(element('th','',name));
      for (const variant of ['base','fit']) tr.insertCell().textContent = v[metric][variant].toFixed(2)+units;
    }
    const link = element('a','','Evaluation details');
    link.href = player+'/docs/instruments/evaluation';
    ui.pScores.append(table,element('p','','Lower errors and higher overlap indicate a closer match. '+
      (v.pitch_cents == null ? '' : 'Median absolute pitch error was '+v.pitch_cents.toFixed(2)+' cents.')),link);
    if (v.replay && row.development) {
      const {bands_db:bands,matched} = row.development;
      const method = element('a','','How we tested the decay');
      method.href = player+'/docs/instruments/bench/mallets';
      ui.pScores.append(element('p','',
        'We tested the revised decay against the previous player. Spectral error fell on '+
        bands.improved+' of '+matched+' matched strikes. For each test we left that pitch out of calibration.'),method);
    }
  }
  return {setup, measurements, evidence};
})();
