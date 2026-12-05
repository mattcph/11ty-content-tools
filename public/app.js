// The package's own page: the list of tools, the choice of tool, the way back, and the form (public/form/) mounted in it. SCMS does not use this page: its
// editor reads and writes the entries itself, and shows the same form in its own window. With `embedded=1` in the address this page is the form alone.
import { mountForm } from './form/form.mjs';
import { fetchTransport } from './form/transport.mjs';
const $ = selector => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const initialCollection = params.get('collection') || '';
// A link that names an entry as well (?collection=events&slug=summer-fair) opens that entry, as choosing it in the list and pressing Load does.
const initialSlug = params.get('slug') || '';
// SCMS shows each form beside its own list and says so (`embedded=1`): the form then has no title, no choice of type and nowhere to go back to.
const embedded = params.get('embedded') === '1';
const token = location.hash.slice(1) || sessionStorage.getItem('content-tools-token') || '';
if (token) sessionStorage.setItem('content-tools-token', token);
history.replaceState(null, '', location.pathname);
const transport = fetchTransport({ token });

const form = mountForm($('#form-host'), {
  transport, embedded,
  onLoaded(meta) {
    $('#landing').hidden = true;
    $('#type-picker').hidden = embedded; $('#back-link').hidden = embedded; $('#collection-title').parentElement.hidden = embedded;
    history.replaceState(null, '', `${location.pathname}?collection=${encodeURIComponent(meta.collection)}`);
    $('#site-name').textContent = meta.siteName; $('#collection-title').textContent = meta.label; document.title = `${meta.label} · Content tools`;
    $('#content-type').replaceChildren(...meta.collections.map(item => new Option(item.label, item.key))); $('#content-type').value = meta.collection;
    $('#preview').hidden = !meta.previewUrl; if (meta.previewUrl) $('#preview').href = meta.previewUrl;
  },
  onError() { $('#content-type').value = form.meta?.collection ?? ''; }
});

$('#back-to-tools').addEventListener('click', e => {
  if (form.isBusy() || !form.canLeave()) { e.preventDefault(); return; }
  form.leave();
});
$('#content-type').addEventListener('change', async e => {
  if (form.isBusy() || !form.canLeave()) { e.target.value = form.meta?.collection ?? ''; return; }
  form.leave(); e.target.disabled = true;
  try { await form.open({ collection: e.target.value }); } finally { e.target.disabled = false; }
});
addEventListener('beforeunload', e => { if (form.isDirty() || form.isBusy()) { e.preventDefault(); e.returnValue = ''; } });

async function loadLanding() {
  try {
    const catalog = await transport.request('/api/catalog');
    $('#collection-title').textContent = 'Content tools'; $('#site-name').textContent = catalog.siteName;
    $('#preview').hidden = !catalog.previewUrl; if (catalog.previewUrl) $('#preview').href = catalog.previewUrl;
    const grid = $('#tools-grid'); grid.replaceChildren();
    for (const tool of catalog.tools) {
      const card = document.createElement('article'); card.className = 'tool-card';
      const heading = document.createElement('h2'); heading.textContent = tool.label;
      const description = document.createElement('p'); description.className = 'tool-description'; description.textContent = tool.description;
      card.append(heading, description);
      if (tool.available) { const link = document.createElement('a'); link.className = 'tool-action'; link.href = tool.href; link.textContent = `Open ${tool.label}`; card.append(link); }
      else { const availability = document.createElement('p'); availability.className = 'tool-availability'; availability.textContent = tool.availability; const button = document.createElement('button'); button.type = 'button'; button.disabled = true; button.textContent = 'Coming soon'; card.append(availability, button); }
      grid.append(card);
    }
    $('#landing').hidden = false;
  } catch (e) { form.error(e); }
}
if (initialCollection) await form.open({ collection: initialCollection, slug: initialSlug }); else await loadLanding();
