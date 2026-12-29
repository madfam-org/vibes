// The catalogue is also the search index. Only the selected preview needs a response.
const families = {all:'All sounds', instruments:'Instruments', nature:'Nature', voices:'Human voices', animals:'Animals'};
const fold = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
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
  text.append(link,element('span','terms',study.tags.join(' · ')));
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

function showResults() {
  stopPreview();
  const params = new URLSearchParams();
  if (family !== 'all') params.set('family',family);
  if (ui.search.value) params.set('q',ui.search.value);
  if (ui.sort.value !== 'name') params.set('sort',ui.sort.value);
  const query = params.size ? '?' + params : '';
  history.replaceState(null,'',location.pathname + query);
  ui.browse.href = location.pathname + query;
  ui.browse.textContent = family === 'all' ? 'Browse sounds' : 'Back to '+families[family].toLowerCase();
  const words = fold(ui.search.value.trim()).split(/\s+/);
  const matches = catalog.complexes.filter(row => {
    const study = studyOf(row);
    const key = fold([row.name.en,row.name.es,row.slug,families[study.family],...study.tags].join(' '));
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
  ui.clear.hidden = !ui.search.value && family === 'all';
  ui.empty.hidden = filtered.length !== 0;
  ui.results.replaceChildren(...filtered.map(resultItem));
}

let family, previous, lastLink;
function openView() {
  stopPreview();
  const row = catalog.complexes.find(r => r.slug === location.hash.slice(1));
  ui.library.hidden = Boolean(row);
  document.querySelector('.lab').hidden = !row;
  ui.back.hidden = !row;
  ui.title.textContent = row ? row.name.en : 'Vibration lab';
  document.title = ui.title.textContent + ' · Vibes';
  if (row) {
    if (!previous) lastLink = document.activeElement;
    ui.sourceLink.href = 'https://github.com/madfam-org/sound-hyperobjects/tree/main/'+row.slug+'/docs';
    ui.source.value = row.slug;
    reset();
    window.scrollTo(0,0);
    ui.title.focus({preventScroll:true});
  } else {
    ++serial;
    clearTimeout(pending);
    status();
    ui.export.disabled = true;
    if (!ui.results.childElementCount) showResults();
    if (previous && lastLink?.isConnected) lastLink.focus();
  }
  previous = row;
}

function collection() {
  const params = new URLSearchParams(location.search);
  family = Object.hasOwn(families,params.get('family')) ? params.get('family') : 'all';
  ui.search.value = (params.get('q') || '').slice(0,120);
  if (['low','high','modes'].includes(params.get('sort'))) ui.sort.value = params.get('sort');
  for (const [id,label] of Object.entries(families)) {
    const button = element('button','',label+' ');
    button.type = 'button';
    button.dataset.family = id;
    button.append(element('span','',''));
    button.onclick = () => {family = id; showResults();};
    ui.families.append(button);
  }
  ui.sort.onchange = showResults;
  ui.search.oninput = showResults;
  ui.clear.onclick = () => {family = 'all'; ui.search.value = ''; showResults(); ui.search.focus();};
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
