// The catalogue is also the search index. Only the selected preview needs a response.
const families = {all:'All sounds', instruments:'Instruments', nature:'Nature', voices:'Human voices', animals:'Animals'};
const fold = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const isPhysical = row => row.graph.meta?.study?.tags?.includes('physical') === true;
const originOf = row => isPhysical(row) ? 'physical' : ({'VSCO 2 CE':'vsco', FSD50K:'fsd'})[row.graph.meta?.provenance?.library] || 'original';
const studyOf = row => row.graph.meta?.study || {
  family:'instruments', hz:220, tags:row.excitation.role === 'string'
    ? ['guitar','string','pluck','fretboard'] : ['tine','metal','strike']
};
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
  text.append(link,element('span','terms', [credit?.library || (isPhysical(row) ? 'Physical model' : 'Original'), ...study.tags.slice(isPhysical(row) ? 1 : 0,4)].join(' · ')));
  // The authored partial weights before pluck position, tuning and damping.
  const spectrum = element('span','weights','');
  spectrum.setAttribute('aria-hidden','true');
  spectrum.title = isPhysical(row) ? 'Compact probe at the reference position' : 'Relative weights of the authored partials';
  const max = Math.max(...row.modes.map(m => m.gain));
  for (const mode of row.modes) {
    const bar = document.createElement('i');
    bar.style.height = (100*mode.gain/max)+'%';
    spectrum.append(bar);
  }
  const hz = element('span','frequency',short(study.hz)+' Hz');
  const modes = element('span','mode-count',isPhysical(row) ? 'Probe' : row.modes.length+' modes');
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

let collectionSize;
async function offlineCollection() {
  const count = Number(ui.pShow.lastChild.textContent);
  const complete = () => count > 1 && ui.origin.value === 'physical' && results.length === count;
  ui.pCollection.hidden = true;
  if (!complete()) return;
  try {
    // Do not transfer even one graph to find the size of the download.
    collectionSize ??= fetch(ui.pCollection.href,{method:'HEAD',redirect:'error'});
    const reply = await collectionSize;
    const bytes = Number(reply.headers.get('X-Vibes-Bytes'));
    if (!reply.ok || Number(reply.headers.get('X-Vibes-Models')) !== count || !bytes) {
      collectionSize = null;
      return;
    }
    const size = Math.ceil(bytes/1e5)/10;
    ui.pCollection.textContent = 'Save all '+count+' models offline · '+size+' MB';
    ui.pCollection.hidden = !complete();
  } catch {
    collectionSize = null;
  }
}

function showResults() {
  stopPreview();
  const params = new URLSearchParams();
  if (family !== 'all') params.set('family',family);
  if (ui.search.value) params.set('q',ui.search.value);
  if (ui.sort.value !== 'browse') params.set('sort',ui.sort.value);
  if (ui.origin.value !== 'all') params.set('source',ui.origin.value);
  const query = params.size ? '?' + params : '';
  PhysicalSelection.replace(new URL(location.pathname + query,location.href),Boolean(location.hash));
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
  ui.pShow.setAttribute('aria-pressed',String(ui.origin.value === 'physical'));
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
  offlineCollection();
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
  ui.credits.replaceChildren('Graph based on ',link(recording,p.url),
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

const driveFields = ['port','node','air','signal','effort','hardness','mix','register','to','sweep','shift','fit','contact','technique','stroke'];

// Restoring the search results must not turn an ambiguous sweep into a valid one.
function restoreDrive(params, target) {
  for (const key of driveFields) {
    target.delete(key);
    for (const value of params.getAll(key)) target.append(key,value);
  }
}

let family, previous, lastLink, navigation = 0;
async function openView() {
  stopPreview();
  clearInspection();
  Physical.close();
  data = null;
  const request = ++navigation;
  ++serial;
  clearTimeout(pending);
  status();
  ui.credits.hidden = true;
  disablePreviews();
  const row = catalog.complexes.find(r => r.slug === location.hash.slice(1));
  ui.tagline.textContent = row
    ? originOf(row) === 'original' ? 'Simulation from an authored graph' : 'The graph plays without a recording'
    : 'Play a graph or open a sound to inspect it';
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
      if (isPhysical(row)) {
        source = row;
        await Physical.open(row);
        return;
      }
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
    if (driveFields.some(key => new URLSearchParams(location.search).has(key))) PhysicalSelection.replace(new URL(ui.browse.href),true);
    if (!ui.results.childElementCount) showResults();
    if (previous && lastLink?.isConnected) lastLink.focus();
    previous = null;
  }
}

// Back and Forward may only deliver popstate when the query also changes.
// A direct model choice can deliver both events. Let it finish clearing
// the old controls first, then open the resulting view exactly once.
function followViews(show) {
  let shown;
  function visit() {
    if (shown === location.hash) return;
    shown = location.hash;
    show();
  }
  window.addEventListener('hashchange',visit);
  window.addEventListener('popstate',() => {
    // A history jump can revisit this same model at another position.
    // In-place edits replace the query, so even the last opened URL can
    // be stale. Deduplicate events only within the new navigation.
    shown = undefined;
    setTimeout(visit,0);
  });
  visit();
}

function collection() {
  const params = new URLSearchParams(location.search);
  family = Object.hasOwn(families,params.get('family')) ? params.get('family') : 'all';
  ui.search.value = (params.get('q') || '').slice(0,120);
  if (['name','low','high','modes'].includes(params.get('sort'))) ui.sort.value = params.get('sort');
  if (['fsd','vsco','original','physical'].includes(params.get('source'))) ui.origin.value = params.get('source');
  for (const [id,label] of Object.entries(families)) {
    const button = element('button','',label+' ');
    button.type = 'button';
    button.dataset.family = id;
    button.append(element('span','',''));
    button.onclick = () => {family = id; showResults();};
    ui.families.append(button);
  }
  Physical.bind();
  const count = catalog.complexes.filter(isPhysical).length;
  ui.pShow.hidden = count === 0;
  ui.pShow.lastChild.textContent = count;
  ui.pShow.onclick = () => {
    family = 'all';
    ui.origin.value = ui.origin.value === 'physical' ? 'all' : 'physical';
    showResults();
  };
  ui.sort.onchange = showResults;
  ui.origin.onchange = showResults;
  ui.more.onclick = () => {
    const start = shown;
    more();
    ui.results.children[start]?.querySelector('.study').focus();
  };
  ui.search.oninput = showResults;
  ui.results.addEventListener('click',PhysicalSelection.flush);
  ui.clear.onclick = () => {family = 'all'; ui.search.value = ''; ui.origin.value = 'all'; showResults(); ui.search.focus();};
  ui.listen.onclick = () => preview(ui.listen,source,data);
  ui.original.onclick = () => preview(ui.original,source,null,'original');
  ui.inspector.ontoggle = inspectIfOpen;
  ui.graphOnly.onclick = () => preview(ui.graphOnly,source,data,'modal');
  ui.assisted.onclick = () => preview(ui.assisted,source,data,'assisted');
  ui.renderWav.onclick = () => saveSound(ui.renderWav);
  ui.savePlayer.onclick = () => saveSound(ui.savePlayer);
  ui.recording.onclick = () => saveSound(ui.recording);
  for (const [field,out] of Object.values(layerFields)) {
    ui[field].oninput = () => {
      stopPreview();
      clearInspection();
      ui[out].value = ui[field].value+'%';
      ui[field].setAttribute('aria-valuetext', ui[out].value);
      if (fitted(source) && !ui.export.disabled) drawGraph();
    };
  }
  ui.texture.oninput = () => {
    stopPreview();
    clearInspection();
    ui.amount.value = ui.texture.value + '%';
  };
  ui.browse.onclick = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    PhysicalSelection.flush();
    location.hash = '';
  };
  window.addEventListener('pagehide',stopPreview);
  document.addEventListener('visibilitychange',() => {if (document.hidden) stopPreview();});
  const hash = location.hash;
  showResults();
  if (hash) {
    const next = new URL(location.href);
    restoreDrive(params,next.searchParams);
    next.hash = hash;
    PhysicalSelection.replace(next,true);
  }
  followViews(openView);
}
