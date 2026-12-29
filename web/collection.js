// The catalogue is also the search index. Only the selected preview needs a response.
const families = {all:'All sounds', instruments:'Instruments', nature:'Nature', voices:'Human voices', animals:'Animals'};
const fold = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const originOf = row => ({'VSCO 2 CE':'vsco', FSD50K:'fsd'})[row.graph.meta?.provenance?.library] || 'original';
const studyOf = row => row.graph.meta?.study || {
  family:'instruments', hz:220, tags:row.excitation.role === 'string'
    ? ['guitar','string','pluck','fretboard'] : ['tine','metal','strike']
};
let context, active, audition = 0;
function stopPreview() {
  audition++;
  if (active) {
    active.node?.stop();
    active.button.setAttribute('aria-pressed','false');
    active.button.textContent = active.original;
    active = null;
  }
  ui.audioError.hidden = true;
}

async function preview(button, row, resolved) {
  const current = active?.button === button;
  stopPreview();
  if (current) return;
  const token = audition;
  const study = studyOf(row);
  active = {button, original:button.textContent};
  button.textContent = 'Stop';
  button.setAttribute('aria-pressed','true');
  try {
    context ??= new AudioContext();
    await context.resume();
    if (token !== audition) return;
    if (!resolved) {
      const params = new URLSearchParams({complex:row.slug, frequency_hz:study.hz});
      if (row.excitation.role === 'string') params.set('length_mm',650);
      resolved = await get('/api/v1/response?' + params);
    }
    if (token !== audition) return;
    const samples = previewSamples(resolved, study, context.sampleRate);
    if (!samples.some(x => x !== 0)) throw new Error('No modes in the preview range. Try a different frequency.');
    const buffer = context.createBuffer(1,samples.length,context.sampleRate);
    buffer.copyToChannel(samples,0);
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.connect(context.destination);
    node.onended = () => { if (token === audition) stopPreview(); };
    node.start();
    active.node = node;
  } catch (error) {
    if (token !== audition) return;
    stopPreview();
    ui.audioError.textContent = error.message || 'Audio unavailable. Check browser playback settings.';
    ui.audioError.hidden = false;
  }
}

function element(type, className, text) {
  const el = document.createElement(type);
  el.className = className;
  el.textContent = text;
  return el;
}

function resultItem(row) {
  const study = studyOf(row);
  const li = element('li',study.family,'');
  const button = element('button','play','Preview');
  button.type = 'button';
  button.setAttribute('aria-pressed','false');
  button.setAttribute('aria-describedby','sound-'+row.slug);
  button.onclick = () => preview(button,row);
  const link = element('a','study',row.name.en);
  link.href = '#'+row.slug;
  link.id = 'sound-'+row.slug;
  const family = element('span','family',families[study.family]);
  const text = element('div','description','');
  const credit = row.graph.meta?.provenance;
  text.append(link,element('span','terms', [credit?.library || 'Original', ...study.tags.slice(0,3)].join(' · ')));
  // The authored partial weights before pluck position, tuning and damping.
  const spectrum = element('span','weights','');
  spectrum.setAttribute('aria-hidden','true');
  spectrum.title = 'Relative weights of the authored partials';
  const max = Math.max(...row.modes.map(m => m.gain));
  for (const mode of row.modes) {
    const bar = document.createElement('i');
    bar.style.height = (100*mode.gain/max)+'%';
    spectrum.append(bar);
  }
  const hz = element('span','frequency',short(study.hz)+' Hz');
  const modes = element('span','mode-count',row.modes.length+' modes');
  li.append(button,text,family,spectrum,modes,hz);
  return li;
}

function interleave(rows, keyFor) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFor(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const ordered = [];
  for (let i = 0; ordered.length < rows.length; i++) {
    for (const group of groups.values()) if (group[i]) ordered.push(group[i]);
  }
  return ordered;
}

// Alternate families and sound names before repeating takes of the same sound.
function varied(rows) {
  const byName = interleave(rows, row => studyOf(row).family + '/' + row.name.en.split(' · ')[0]);
  return interleave(byName, row => studyOf(row).family);
}

let results, shown;
function more() {
  const next = results.slice(shown, shown+36);
  ui.results.append(...next.map(resultItem));
  shown += next.length;
  ui.more.hidden = shown === results.length;
  ui.more.textContent = 'Show '+Math.min(36, results.length-shown)+' more';
}

function showResults() {
  stopPreview();
  const params = new URLSearchParams();
  if (family !== 'all') params.set('family',family);
  if (ui.search.value) params.set('q',ui.search.value);
  if (ui.sort.value !== 'browse') params.set('sort',ui.sort.value);
  if (ui.origin.value !== 'all') params.set('source',ui.origin.value);
  const query = params.size ? '?' + params : '';
  history.replaceState(null,'',location.pathname + query);
  ui.browse.href = location.pathname + query;
  ui.browse.textContent = family === 'all' ? 'Browse sounds' : 'Back to '+families[family].toLowerCase();
  const words = fold(ui.search.value.trim()).split(/\s+/);
  const matches = catalog.complexes.filter(row => {
    if (ui.origin.value !== 'all' && originOf(row) !== ui.origin.value) return false;
    const study = studyOf(row);
    const p = row.graph.meta?.provenance;
    const key = fold([row.name.en,row.name.es,row.slug,families[study.family],p?.creator,p?.library,...study.tags].join(' '));
    return words.every(word => key.includes(word));
  });
  for (const button of ui.families.children) {
    const key = button.dataset.family;
    button.setAttribute('aria-pressed', String(key === family));
    button.lastChild.textContent = matches.filter(row => key === 'all' || studyOf(row).family === key).length;
  }
  const filtered = matches.filter(row => family === 'all' || studyOf(row).family === family);
  const sort = ui.sort.value;
  filtered.sort((a,b) => {
    const diff = studyOf(a).hz-studyOf(b).hz;
    const order = sort === 'modes' ? b.modes.length-a.modes.length
      : sort === 'low' ? diff : sort === 'high' ? -diff : 0;
    return order || a.name.en.localeCompare(b.name.en,'en');
  });
  ui.resultCount.textContent = filtered.length + (filtered.length === 1 ? ' sound' : ' sounds');
  ui.clear.hidden = !ui.search.value && family === 'all' && ui.origin.value === 'all';
  ui.empty.hidden = filtered.length !== 0;
  results = sort === 'browse' ? varied(filtered) : filtered;
  shown = 0;
  ui.results.replaceChildren();
  more();
}

function showCredit(row) {
  const p = row.graph.meta?.provenance;
  ui.credits.hidden = false;
  if (!p) {
    ui.credits.textContent = 'Original study · Hand-authored MIT graph';
    return;
  }
  const link = (label, url) => {
    const a = element('a','',label);
    if (url.startsWith('https://')) a.href = url;
    return a;
  };
  const recording = p.dataset ? 'Freesound recording '+p.id : p.library+' sample';
  ui.credits.replaceChildren('Model based on ',link(recording,p.url),
    ' by '+p.creator+' · ',link('CC0 recording',p.licence_url),' · MIT graph');
  if (p.dataset) {
    const d = p.dataset;
    const details = document.createElement('details');
    details.append(element('summary','','Dataset credit · '+d.title+' · CC BY 4.0'),
      link(d.title,d.source),' by '+d.creator+' · ',link('CC BY 4.0',d.licence_url),
      '. '+d.changes);
    ui.credits.append(details);
  } else if (p.credits) {
    ui.credits.append(' · '+p.credits);
  }
}

let family, previous, lastLink, navigation = 0;
async function openView() {
  stopPreview();
  const request = ++navigation;
  ++serial;
  clearTimeout(pending);
  status();
  ui.credits.hidden = true;
  ui.listen.disabled = ui.export.disabled = true;
  const row = catalog.complexes.find(r => r.slug === location.hash.slice(1));
  if (row && !previous) lastLink = document.activeElement;
  ui.library.hidden = Boolean(row);
  const lab = document.querySelector('.lab');
  lab.hidden = true;
  lab.querySelector('section').hidden = true;
  ui.back.hidden = !row;
  ui.title.textContent = row ? row.name.en : 'Vibration lab';
  document.title = ui.title.textContent + ' · Vibes';
  if (row) {
    previous = row;
    ui.sourceLink.href = 'https://github.com/madfam-org/sound-hyperobjects/tree/main/'+row.slug+'/docs';
    ui.source.value = row.slug;
    window.scrollTo(0,0);
    ui.title.focus({preventScroll:true});
    status('Loading graph…');
    try {
      const detail = await get('/api/v1/complexes?slug='+encodeURIComponent(row.slug));
      if (request !== navigation) return;
      source = detail;
      showCredit(source);
      lab.hidden = false;
      reset();
    } catch (error) {
      if (request === navigation) status(error.message + ' Return to the list to try again.');
    }
  } else {
    if (!ui.results.childElementCount) showResults();
    if (previous && lastLink?.isConnected) lastLink.focus();
    previous = null;
  }
}

function collection() {
  const params = new URLSearchParams(location.search);
  family = Object.hasOwn(families,params.get('family')) ? params.get('family') : 'all';
  ui.search.value = (params.get('q') || '').slice(0,120);
  if (['name','low','high','modes'].includes(params.get('sort'))) ui.sort.value = params.get('sort');
  if (['fsd','vsco','original'].includes(params.get('source'))) ui.origin.value = params.get('source');
  for (const [id,label] of Object.entries(families)) {
    const button = element('button','',label+' ');
    button.type = 'button';
    button.dataset.family = id;
    button.append(element('span','',''));
    button.onclick = () => {family = id; showResults();};
    ui.families.append(button);
  }
  ui.sort.onchange = showResults;
  ui.origin.onchange = showResults;
  ui.more.onclick = () => {
    const start = shown;
    more();
    ui.results.children[start]?.querySelector('.study').focus();
  };
  ui.search.oninput = showResults;
  ui.clear.onclick = () => {family = 'all'; ui.search.value = ''; ui.origin.value = 'all'; showResults(); ui.search.focus();};
  ui.listen.onclick = () => preview(ui.listen,source,data);
  ui.browse.onclick = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    location.hash = '';
  };
  window.addEventListener('hashchange',openView);
  window.addEventListener('pagehide',stopPreview);
  document.addEventListener('visibilitychange',() => {if (document.hidden) stopPreview();});
  const hash = location.hash;
  showResults();
  if (hash) history.replaceState(null,'',location.pathname+location.search+hash);
  openView();
}
