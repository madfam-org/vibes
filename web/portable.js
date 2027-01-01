// SPDX-License-Identifier: AGPL-3.0-only
// Only the trusted module sources in the signed script can become code. The
// instruments below are data, even if a title or node contains HTML.
const packaged = (() => {
  // Reuse one worker URL and the same strict-mode solver body on both threads.
  const code = '('+synthesis.toString()+')().listen();';
  const worker = URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  let comparison;
  const index = JSON.parse(ui.catalogue.textContent);
  async function unpack(slug,view,signal) {
    if (signal.aborted) throw new DOMException('Cancelled','AbortError');
    if (!globalThis.DecompressionStream) {
      throw Error('Open this file in a browser that supports gzip decompression.');
    }
    const key = slug+'.'+view+'.json.gz';
    try {
      const encoded = document.getElementById(key).textContent;
      const bytes = Uint8Array.from(atob(encoded),c => c.charCodeAt(0));
      if (crypto.subtle) {
        const sum = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        if (Array.from(sum,n => n.toString(16).padStart(2,'0')).join('') !== index.checks[key]) {
          throw Error('Digest mismatch');
        }
      }
      const raw = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'),{signal});
      return await new Response(raw).arrayBuffer();
    } catch {
      if (signal.aborted) throw new DOMException('Cancelled','AbortError');
      throw Error('This model is incomplete. Download a new copy or choose another model.');
    }
  }

  return {
    index:async () => index,
    runtime:async () => synthesis().api,
    worker:() => new Worker(worker),
    compare() {
      comparison ??= URL.createObjectURL(new Blob(['('+compareRecording.toString()+')();'],{type:'text/javascript'}));
      return new Worker(comparison);
    },
    program:(row,signal) => unpack(row.slug,'program',signal),
    async nodes(slug,signal) {
      const raw = await unpack(slug,'nodes',signal);
      return JSON.parse(new TextDecoder().decode(raw));
    },
    async files(row,bytes,signal) {
      const graphData = await unpack(row.slug,'graph',signal);
      const url = raw => URL.createObjectURL(new Blob([raw],{type:'application/json'}));
      const graph = url(graphData), program = url(bytes);
      return {graph,program,release() {
        URL.revokeObjectURL(graph);
        URL.revokeObjectURL(program);
      }};
    }
  };
})();

const Physical = createPhysicalLab(packaged);
function preview(button,row) {
  return playPreview(button,async signal => {
    const {channels} = await Physical.previewSound(row,signal);
    return {channels,rate:Physical.rate};
  });
}

async function browse() {
  const {instruments} = await packaged.index();
  const point = JSON.parse(ui.point.textContent);
  const first = instruments[0];
  let navigation = 0;
  async function open() {
    const ticket = ++navigation;
    stopPreview();
    Physical.close();
    status('Opening the model…');
    const row = instruments.find(r => r.slug === PhysicalSelection.slug()) || first;
    const current = PhysicalSelection.read();
    const embedded = row === first ? point : null;
    const saved = embedded && (!current.has('port') || current.get('port') === String(embedded.port))
      ? embedded : null;
    if (PhysicalSelection.slug() !== row.slug) PhysicalSelection.replace(new URL('#'+row.slug,location.href),true);
    if (saved && Number.isInteger(saved.port)) {
      PhysicalSelection.update({port:saved.port,node:current.get('node') ?? saved.node});
    }
    ui.title.textContent = row.name.en;
    document.title = row.name.en+' · Vibes';
    ui.tagline.textContent = '';
    window.scrollTo(0,0);
    ui.title.focus({preventScroll:true});
    try {
      await Physical.open(row,saved,embedded);
      ui.recover.hidden = true;
    } catch (error) {
      if (ticket !== navigation) return;
      Physical.close();
      status(error.message);
      const others = instruments.filter(r => r !== row);
      ui.recover.hidden = !others.length;
      ui.fallback.replaceChildren(new Option('Choose another model',''),...others.map(r => new Option(r.name.en,r.slug)));
    }
  }
  ui.fallback.onchange = () => {if (ui.fallback.value) PhysicalSelection.open(ui.fallback.value);};
  Physical.bind();
  window.addEventListener('hashchange',open);
  await open();
}

browse().catch(() => status('This lab could not start. Open a fresh copy in a current browser.'));
