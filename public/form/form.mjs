// The form of a content tool (News, Events, Blog, Products): fields, images, review and save, with its list of entries and the recovery of what was being
// typed. It is a part of a page: `mountForm(host, options)` puts it in `host`, and the page decides everything around it (the title, which tool, where to go
// back). It reaches the tool through `options.transport` and tells the page what happens through `options`:
//   transport     `request(path, { body, as })`, see transport.mjs
//   embedded      shown beside a list of entries by SCMS: no search, no choice of entry (the page opens one with `open`), and questions asked in the page
//   inPage        ask questions in the page and not with the browser's confirm box (true when embedded)
//   theme         'light', 'dark' or 'auto' for the Markdown editor, and themeColors over it (see setTheme)
//   title, onClose  when embedded and `onClose` is given, the bar of the form's sections also has the name of what is open (`title`, then `setTheme`'s neighbour
//                 `setTitle(text)`) and a Close button that calls `onClose()`: the page leaves the form's own bar to the form, so the two stay in view together
//   onLoaded(meta)  a tool was opened       onDirty(boolean)  unsaved text appeared or went       onError(error)  a tool could not be opened
//   onSaved({ kind, collection, slug, title, status, date, url, draft })  an entry was saved, archived or restored
// and gives back { open({ collection, slug }), isDirty(), isBusy(), mayLeave(), canLeave(), leave(), error(e), setTheme(theme, colors), setTitle(text), meta }.
import { getDraft, putDraft, deleteDraft } from './drafts.mjs';
import { markup } from './markup.mjs';
import { createAsk } from './dialogs.mjs';
import { markdownEditor } from './markdown-editor.mjs';
import { fold, localNow, slugify } from './util.mjs';

export function mountForm(host, options = {}) {
  const { transport, embedded = false, inPage = embedded } = options;
  host.classList.add('ct-form');
  host.append(...new DOMParser().parseFromString(markup, 'text/html').body.childNodes);
  const $ = selector => host.querySelector(selector);
  const all = selector => host.querySelectorAll(selector);
  let meta, record = null, images = [], hero = '', dirty = false, busy = false, section = 'details', timeChoices = {};
  const setDirty = value => { if (dirty !== value) { dirty = value; options.onDirty?.(value); } };
  let activeCollection = '', recordItems = [], slugTouched = false, recoveryTimer, recoveryCopy;
  const recoveryKey = () => `${meta.siteKey}/${activeCollection}`;
  const discardRecovery = () => { clearTimeout(recoveryTimer); $('#recovery').hidden = true; if (meta) deleteDraft(recoveryKey()).catch(() => {}); };
  const slugify = value => value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120);
  const imageObserver = new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) { imageObserver.unobserve(entry.target); loadPreview(entry.target); } }, { rootMargin: '200px' });
  async function loadPreview(preview) {
    const image = images.find(image => (image.id || image.clientId) === preview.dataset.imageId);
    if (!image || image.preview || !record) return;
    try {
      const stored = await transport.request(scopedPath(`/api/image?slug=${encodeURIComponent(record.slug)}&id=${encodeURIComponent(image.id)}&variant=card`), { as: 'blob' });
      const url = URL.createObjectURL(/\.svg$/i.test(image.src || '') ? new Blob([stored], { type: 'image/svg+xml' }) : stored);
      if (!images.includes(image)) { URL.revokeObjectURL(url); return; }
      image.preview = url; blobs.add(url); preview.src = url;
    } catch (e) { error(e); }
  }
  const controls = new Map(), blobs = new Set();
  // A request is for the tool that is open: the address says which.
  const scopedPath = path => {
    const url = new URL(path, 'http://form.invalid');
    if (activeCollection && !url.searchParams.has('collection')) url.searchParams.set('collection', activeCollection);
    return url.pathname + url.search;
  };
  const request = (path, body) => transport.request(scopedPath(path), body === undefined ? {} : { body });
  function error(e) {
    $('#error').textContent = e.message;
    if (e.field && controls.has(e.field)) { const control = controls.get(e.field); showSection(meta.fields.find(field => field.key === e.field).section); control.closest('details')?.setAttribute('open', ''); control.setAttribute('aria-invalid', 'true'); const message = $(`#error-${e.field}`); message.textContent = e.message; control.setAttribute('aria-describedby', message.id); control.focus(); }
   $('#date-choices').replaceChildren();
    for (const [key, choices] of Object.entries(e.fields || {})) {
      const label = document.createElement('label'); label.textContent = `UTC offset for ${key}`;
      const select = document.createElement('select'); select.append(new Option('Choose which occurrence', ''));
      for (const value of choices) select.append(new Option(value, value));
      select.addEventListener('change', () => { timeChoices[key] = select.value; setDirty(true); });
      label.append(select); $('#date-choices').append(label);
    }
  }
  const clearError = () => { for (const control of controls.values()) { control.removeAttribute('aria-invalid'); control.removeAttribute('aria-describedby'); } for (const message of all('.field-error')) message.textContent = ''; $('#error').textContent = ''; $('#date-choices').replaceChildren(); };
  const changed = () => {
    setDirty(true); $('#status').textContent = 'Unsaved changes'; clearTimeout(recoveryTimer);
    recoveryTimer = setTimeout(() => {
      const form = Object.fromEntries([...controls].map(([key, el]) => [key, el.type === 'checkbox' ? el.checked : el.value]));
      putDraft(recoveryKey(), { record, form, hero, images: images.map(({preview, ...image}) => image), timeChoices, slugTouched }).catch(() => { $('#status').textContent = 'Unsaved changes · local recovery unavailable'; });
    }, 400);
  };
  function localNow(zone) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(p => [p.type, p.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  }
  function renderFields() {
    let advanced;
    if (meta.productActions) { advanced = document.createElement('details'); advanced.className = 'wide'; const summary = document.createElement('summary'); summary.textContent = 'Optional details and address'; const group = document.createElement('div'); group.className = 'fields'; advanced.append(summary, group); $('#details > .fields').append(advanced); }
    for (const field of meta.fields) {
      const markdown = field.type === 'markdown' && typeof window.OverType === 'function';
      const label = document.createElement(markdown ? 'div' : 'label'); if (!markdown) label.textContent = field.label;
      const el = markdown ? markdownEditor(field, label) : document.createElement(['textarea','markdown','lines'].includes(field.type) ? 'textarea' : field.type === 'select' ? 'select' : 'input');
      el.id = `field-${field.key}`; el.name = field.key;
      if (el.tagName === 'INPUT') el.type = ({ checkbox: 'checkbox', datetime: 'datetime-local', url: 'url' })[field.type] || 'text';
      if (field.type === 'select') { el.append(new Option('Choose', '')); for (const value of field.options) el.append(new Option(field.optionLabels?.[value] || value, value)); }
      if (field.type === 'markdown' && !markdown) el.dataset.markdown = '';
      if (['textarea','markdown','lines'].includes(field.type)) label.classList.add('wide');
      if (field.type === 'checkbox') { label.classList.add('checkbox'); label.prepend(el); } else if (!markdown) label.append(el);
      el.required = Boolean(field.required);
      const message = document.createElement('small'); message.className = 'field-error'; message.id = `error-${field.key}`; label.append(message);
      if (field.help) { const help = document.createElement('small'); help.textContent = field.help; label.append(help); }
      el.addEventListener('input', () => { if (field.key === 'slug') slugTouched = true; if (field.key === 'title' && !record && !slugTouched) controls.get('slug').value = slugify(el.value); changed(); if (field.type === 'datetime' || field.key === 'timezone') timeChoices = {}; renderReview(); });
      controls.set(field.key, el); const optional = advanced && ['slug','date','timezone','author','tags','website'].includes(field.key); (optional ? advanced.querySelector('.fields') : $(`#${field.section} > .fields`)).append(label);
    }
    if (advanced) $('#details > .fields').append(advanced);
  }
  function dataFromForm() {
    const data = {};
    for (const field of meta.fields) {
      const el = controls.get(field.key);
      let value = field.type === 'checkbox' ? el.checked : el.value;
      // A loaded offset survives a round trip, including the two occurrences of a repeated local time.
      if (field.type === 'datetime' && record && value === record.form[field.key] && controls.get('timezone').value === record.form.timezone) value = record.data[field.key];
      if (field.key !== 'body') data[field.key] = value;
    }
    return data;
  }
  function renderReview() {
    if (!meta) return;
    const d = dataFromForm(); $('#review-title').textContent = d.title || `Untitled ${meta.singular}`;
    $('#review-details').replaceChildren();
    const details = { Address: `${meta.urlPrefix}${d.slug || '…'}/`, Publication: [d.draft ? 'Draft' : 'Ready for public build', ...(d.date === undefined ? [] : [d.date || (meta.productActions ? 'No publication date' : 'Choose a date')]), ...(d.timezone === undefined ? [] : [d.timezone])].join(' · ') };
    if (meta.collection === 'events') Object.assign(details, { Starts: d.starts || 'Choose a start', Ends: d.ends || 'Not set', Location: d.location || 'Not set' });
    if (meta.collection === 'products') Object.assign(details, { Manufacturer: controls.get('manufacturer').selectedOptions[0]?.textContent || 'Choose a manufacturer', Type: controls.get('productType').selectedOptions[0]?.textContent || 'Choose a product type', Status: controls.get('status').selectedOptions[0]?.textContent || 'Choose a status' });
    if (meta.collection === 'members') Object.assign(details, { Level: controls.get('level').selectedOptions[0]?.textContent || 'Choose a level', ...(d.website ? { Website: d.website } : {}) });
    if (meta.collection === 'blog' && d.categories) details.Categories = d.categories;
    details.Images = meta.logo ? `${images.length} · ${images.length ? 'logo selected' : 'no logo'}` : `${images.length} · ${images.length ? 'default image selected' : 'no gallery'}`;
    for (const [key, value] of Object.entries(details)) {
      const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = key; dd.textContent = value; $('#review-details').append(dt, dd);
    }
    $('#review-body').textContent = controls.get('body').value;
  }
  function showSection(name) {
    section = name;
    for (const button of all('[data-section]')) button.setAttribute('aria-pressed', String(button.dataset.section === name));
    for (const id of ['details', 'text', 'images', 'review']) $(`#${id}`).hidden = meta.productActions && name !== 'review' ? id === 'review' : id !== name;
    renderReview();
  }
  function disposeImages() { for (const url of blobs) URL.revokeObjectURL(url); blobs.clear(); }
  function fresh() {
    disposeImages(); slugTouched = false; record = null; images = []; hero = ''; timeChoices = {};
    for (const field of meta.fields.filter(field => field.type === 'datetime')) controls.get(field.key).type = 'datetime-local';
    $('#sample-notice').hidden = true;
    for (const [key, el] of controls) { if (el.type === 'checkbox') el.checked = key === 'draft'; else el.value = key === 'timezone' ? meta.timezone : key === 'date' ? (meta.productActions ? '' : localNow(meta.timezone)) : key === 'status' && meta.fields.find(field => field.key === key).options.includes('current') ? 'current' : meta.fields.find(field => field.key === key).default || ''; }
    controls.get('slug').readOnly = false; $('#preview-record').hidden = true;
    $('#legacy-image').hidden = true; $('#archive-product').disabled = true;
    setDirty(false); clearError(); $('#records').value = ''; $('#status').textContent = 'New draft · saving does not publish or deploy'; renderImages(); showSection('details');
  }
  async function refreshList() {
    const list = await request('/api/records'), current = $('#records').value;
    renderList(list, current);
  }
  function renderList(list, current = '') { recordItems = list; applyRecordFilter(current); }
  function applyRecordFilter(current = $('#records').value) {
    const query = $('#record-search').value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase(), filter = $('#record-filter').value;
    const labelFor = (key, value) => meta.fields.find(field => field.key === key)?.optionLabels?.[value] || value;
    const list = recordItems.filter(item => `${item.title} ${labelFor('manufacturer',item.manufacturer)} ${labelFor('productType',item.productType)}`.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().includes(query) && (!filter || (filter === 'samples' ? item.sample : filter === 'draft' ? item.draft : filter === 'public' ? item.public : item.status === filter)));
    $('#record-count').textContent = `${list.length} of ${recordItems.length} records`;
    $('#records').replaceChildren(new Option(`Choose a ${meta.singular}`, ''));
    for (const item of list) $('#records').append(new Option(`${item.title}${item.sample ? ' · Sample' : ''}${item.manufacturer ? ' · '+labelFor('manufacturer',item.manufacturer) : ''}${item.status ? ' · '+labelFor('status',item.status) : ''}${item.draft ? ' · Draft' : ''}`, item.slug));
    $('#records').value = current;
  }
  async function display(found) {
    $('#sample-notice').hidden = !found.data.sampleId;
    for (const field of meta.fields.filter(field => field.type === 'datetime')) controls.get(field.key).type = found.dateOnly?.includes(field.key) ? 'date' : 'datetime-local';
    $('#legacy-image').hidden = !found.legacyImage;
    disposeImages(); record = found; images = found.images.map(image => ({ ...image })); hero = found.data.heroImage || images[0]?.id || ''; timeChoices = {};
    for (const [key, el] of controls) {
      const value = key === 'body' ? found.body : found.form[key];
      if (el.type === 'checkbox') el.checked = Boolean(value); else el.value = Array.isArray(value) ? value.join(meta.fields.find(field => field.key === key).type === 'lines' ? '\n' : ', ') : value ?? '';
    }
    controls.get('slug').readOnly = found.data.draft !== true; $('#archive-product').disabled = false;
    slugTouched = true;
    if (meta.previewUrl) { $('#preview-record').href = new URL(found.data.permalink || `${meta.urlPrefix}${found.slug}/`, meta.previewUrl); $('#preview-record').hidden = false; }
    $('#records').value = found.slug; setDirty(false); renderImages(); showSection('details');
  }
  const ask = createAsk(host, inPage);
  const canLeave = () => !dirty || confirm('Discard the unsaved changes in this form?');
  const mayLeave = async () => !dirty || await ask('Discard the unsaved changes in this form?', 'Discard changes');
  function renderImages() {
    imageObserver.disconnect(); $('#image-list').replaceChildren();
    images.forEach((image, index) => {
      const row = document.createElement('div'); row.className = 'image-row'; row.draggable = true;
      row.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-content-image', String(index)); });
      row.addEventListener('dragover', e => e.preventDefault());
      row.addEventListener('drop', e => { const value = e.dataTransfer.getData('application/x-content-image'); if (!value) return; e.preventDefault(); e.stopPropagation(); const from = Number(value); if (!Number.isInteger(from) || from < 0 || from >= images.length) return; images.splice(index, 0, images.splice(from,1)[0]); changed(); renderImages(); });
      const preview = document.createElement('img'); if (image.preview) preview.src = image.preview; else { preview.dataset.imageId = image.id; imageObserver.observe(preview); } preview.loading = 'lazy'; preview.alt = image.alt || ''; row.append(preview);
      const fields = document.createElement('div'); fields.className = 'image-fields';
      const name = document.createElement('p'); name.className = 'image-name'; name.textContent = image.name || `Image ${index + 1}`; fields.append(name);
      for (const [key, text] of [['alt','Alt text'],['caption','Caption'],['credit','Credit']]) {
        const label = document.createElement('label'); label.textContent = text; const input = document.createElement('input'); input.value = image[key] || ''; if (key === 'alt') { input.required = true; input.dataset.alt = ''; } input.addEventListener('input', () => { image[key] = input.value; if (key === 'alt') preview.alt = input.value; changed(); }); label.append(input); fields.append(label);
      }
      const label = document.createElement('label'); label.className = 'checkbox'; const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'default-image'; radio.checked = hero === (image.id || image.clientId); radio.addEventListener('change', () => { hero = image.id || image.clientId; changed(); renderImages(); }); label.append(radio, meta.logo ? 'Logo' : 'Default image'); fields.append(label);
      const actions = document.createElement('div'); actions.className = 'image-actions';
      for (const [text, offset] of [['Up', -1], ['Down', 1]]) { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.disabled = index + offset < 0 || index + offset >= images.length; b.addEventListener('click', () => { [images[index], images[index + offset]] = [images[index + offset], images[index]]; changed(); renderImages(); }); actions.append(b); }
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove'; remove.addEventListener('click', () => { images.splice(index, 1); if (hero === (image.id || image.clientId)) hero = images[0]?.id || images[0]?.clientId || ''; changed(); renderImages(); }); actions.append(remove); fields.append(actions); row.append(fields); $('#image-list').append(row);
    }); renderReview();
  }
  $('#new').addEventListener('click', async () => { if (!busy && await mayLeave()) { discardRecovery(); fresh(); } });
  $('#load').addEventListener('click', async () => {
    if (busy || !$('#records').value || !(await mayLeave())) return;
    discardRecovery(); busy = true; $('#editing-fields').disabled = true;
    try { clearError(); await display(await request(`/api/record?slug=${encodeURIComponent($('#records').value)}`)); $('#status').textContent = 'Loaded · no changes saved'; } catch (e) { error(e); }
    finally { busy = false; $('#editing-fields').disabled = false; }
  });
  for (const button of all('[data-section]')) button.addEventListener('click', () => { showSection(button.dataset.section); if (meta.productActions) $(`#${button.dataset.section}`).scrollIntoView({ block: 'start' }); });
  async function addFiles(files) {
    if (busy) return;
    busy = true; $('#editing-fields').disabled = true;
    try {
      files = [...files]; if (files.length + images.length > meta.maxImages) throw new Error(`Choose at most ${meta.maxImages} images.`);
      for (const file of files) {
        if (file.size > meta.imageBytes) throw new Error('Images must be at most 10 MB each.');
        const url = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
        const clientId = crypto.randomUUID(); images.push({ source: 'new', clientId, name: file.name, data: url.split(',')[1], preview: url, alt: '', caption: '', credit: '' }); hero ||= clientId;
      }
      changed(); clearError(); renderImages();
    } catch (e) { error(e); } finally { busy = false; $('#editing-fields').disabled = false; }
  }
  $('#upload').addEventListener('change', async e => { await addFiles(e.target.files); e.target.value = ''; });
  $('#images').addEventListener('dragover', e => { e.preventDefault(); });
  $('#images').addEventListener('drop', async e => { e.preventDefault(); if (e.dataTransfer.files.length) await addFiles(e.dataTransfer.files); });
  $('#editor').addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return;
    if (record && !dirty) { $('#status').textContent = 'Nothing has changed.'; return; }
    const invalidAlt = [...all('[data-alt]')].find(el => !el.checkValidity());
    if (invalidAlt) { showSection('images'); invalidAlt.reportValidity(); return; }
    const invalid = [...controls].find(([,el]) => !el.checkValidity());
    if (invalid) { const field = meta.fields.find(field => field.key === invalid[0]); showSection(field.section); invalid[1].closest('details')?.setAttribute('open', ''); invalid[1].reportValidity(); return; }
    clearError(); busy = true; $('#editing-fields').disabled = true; $('#status').textContent = 'Saving…';
    try {
      const result = await request('/api/save', { originalSlug: record?.slug || '', etag: record?.etag || '', data: dataFromForm(), body: controls.get('body').value, timeChoices, heroImage: hero, images: images.map(({ preview, ...image }) => image) });
      discardRecovery(); await refreshList(); await display(result); told('saved', result); $('#status').textContent = `Saved ${result.url} · ${result.data.draft ? 'draft stays out of public builds' : 'included in public builds when its publication date is reached'}`;
    } catch (e) { error(e); $('#status').textContent = 'Not saved · your form is still here'; }
    finally { busy = false; $('#editing-fields').disabled = false; }
  });
  $('#add-manufacturer').addEventListener('click', async () => {
    if (busy) return;
    busy = true; $('#editing-fields').disabled = true;
    try {
      clearError();
      const added = await request('/api/manufacturer', { key: $('#manufacturer-key').value, name: $('#manufacturer-name').value });
      const next = await request('/api/meta'); meta = next;
      const select = controls.get('manufacturer');
      select.replaceChildren(new Option('Choose', ''), ...meta.fields.find(field => field.key === 'manufacturer').options.map(value => new Option(meta.fields.find(field => field.key === 'manufacturer').optionLabels[value], value)));
      select.value = added.key; $('#manufacturer-key').value = ''; $('#manufacturer-name').value = ''; changed(); renderReview();
    } catch (e) { error(e); }
    finally { busy = false; $('#editing-fields').disabled = false; }
  });
  $('#archive-product').addEventListener('click', async () => {
    if (busy || !record || !(await ask('Remove this product from the public collection? Its saved files will be archived and can be restored. Unsaved edits will be discarded.', 'Remove product'))) return;
    busy = true; $('#editing-fields').disabled = true;
    try {
      clearError(); const result = await request('/api/archive', { slug: record.slug, etag: record.etag });
      discardRecovery(); fresh(); await refreshList(); await refreshArchives(); told('archived', { slug: record?.slug }); $('#status').textContent = `Archived to ${result.archivedTo}`;
    } catch (e) { error(e); }
    finally { busy = false; $('#editing-fields').disabled = false; }
  });
  async function loadCollection(collection = '') {
    const query = collection ? `?collection=${encodeURIComponent(collection)}` : '';
    busy = true; $('#editing-fields').disabled = true;
    try {
      const [next, list] = await Promise.all([request('/api/meta'+query), request('/api/records'+query)]);
      meta = next; activeCollection = meta.collection;
      $('#workspace').hidden = false;
      // The entry is chosen and loaded by the link, so there is nothing to find or load; New and the sample button stay.
      $('.record-search').hidden = embedded; $('.open-row').hidden = embedded;
      $('#existing-label').textContent = `Existing ${meta.singular}`;
      $('#load').textContent = `Load ${meta.singular}`; $('#new').textContent = `New ${meta.singular}`; $('#save').textContent = `Save ${meta.singular}`;
      $('#image-limit').textContent = meta.logo ? `Up to ${meta.maxImages} images, 10 MB each. JPEG, PNG, WebP or GIF; the logo may also be an SVG (at most 256 KB).` : `Up to ${meta.maxImages} images, 10 MB each. JPEG, PNG, WebP or GIF.`;
      $('#upload').accept = meta.imageTypes || 'image/jpeg,image/png,image/webp,image/gif';
      $('#image-help').textContent = meta.logo ? 'Choose which image is the logo. The others are the gallery. Add alt text for every image.' : 'Choose the default image independently of gallery order. Add alt text for every image.';
      controls.clear(); for (const node of all('.fields')) node.replaceChildren();
      $('#product-actions').hidden = !meta.productActions; $('#archive-product').hidden = !meta.productActions || embedded;
      $('#record-search').value = ''; $('#record-filter').replaceChildren(new Option('All records', ''), new Option('Drafts', 'draft'), new Option('Samples', 'samples'), new Option('Ready for public build', 'public'));
      if (meta.productActions) for (const [key,label] of Object.entries(meta.fields.find(field => field.key === 'status').optionLabels)) $('#record-filter').append(new Option(label,key));
      renderFields(); renderList(list); fresh(); $('#editor').hidden = false;
      await refreshArchives();
      recoveryCopy = await getDraft(recoveryKey()).catch(() => null); $('#recovery').hidden = !recoveryCopy;
      options.onLoaded?.(meta);
    } catch (e) { error(e); options.onError?.(e); }
    finally { busy = false; $('#editing-fields').disabled = false; }
  }
  $('#record-search').addEventListener('input', () => applyRecordFilter());
  $('#record-filter').addEventListener('change', () => applyRecordFilter());
  async function refreshArchives() {
    $('#archive-panel').hidden = true;
    if (!meta.productActions || embedded) return;
    const archives = await request('/api/archives');
    $('#archived-records').replaceChildren(...archives.map(item => new Option(`${item.title} · ${item.archivedAt.slice(0,10)}`, item.archiveId)));
    $('#archive-panel').hidden = !archives.length;
  }
  $('#restore-product').addEventListener('click', async () => {
    if (busy || !$('#archived-records').value || !(await mayLeave())) return;
    busy = true; $('#restore-product').disabled = true; $('#editing-fields').disabled = true;
    try { const result = await request('/api/restore', { archiveId: $('#archived-records').value }); discardRecovery(); await refreshList(); await display(await request(`/api/record?slug=${encodeURIComponent(result.slug)}`)); await refreshArchives(); told('restored', result); $('#status').textContent = `Restored ${result.url}`; }
    catch (e) { error(e); }
    finally { busy = false; $('#restore-product').disabled = false; $('#editing-fields').disabled = false; }
  });
  $('#discard-draft').addEventListener('click', () => { recoveryCopy = null; discardRecovery(); });
  $('#restore-draft').addEventListener('click', async () => {
    if (!recoveryCopy || busy) return;
    const saved = recoveryCopy;
    if (saved.record) await display(saved.record);
    for (const [key,value] of Object.entries(saved.form)) { const control = controls.get(key); if (!control) continue; if (control.type === 'checkbox') control.checked = value; else control.value = value; }
    images = saved.images.map(image => ({ ...image, ...(image.source === 'new' ? { preview: `data:image/*;base64,${image.data}` } : {}) }));
    hero = saved.hero; timeChoices = saved.timeChoices; slugTouched = saved.slugTouched; setDirty(true); renderImages(); $('#recovery').hidden = true; $('#status').textContent = 'Restored unsaved changes · save when ready';
  });

  $('#create-sample').addEventListener('click', async () => {
    if (busy || !(await mayLeave())) return;
    busy = true; $('#editing-fields').disabled = true; $('#create-sample').disabled = true;
    try { clearError(); const result = await request('/api/sample', {}); discardRecovery(); await refreshList(); await display(result); told('saved', result); $('#status').textContent = result.existing ? 'Opened the existing sample draft' : 'Created sample draft · preview only'; }
    catch (e) { error(e); }
    finally { busy = false; $('#editing-fields').disabled = false; $('#create-sample').disabled = false; }
  });
  $('#draft-from-sample').addEventListener('click', async () => {
    if (busy || !record?.data.sampleId || !(await mayLeave())) return;
    busy = true; $('#editing-fields').disabled = true; $('#draft-from-sample').disabled = true;
    try { clearError(); const result = await request('/api/draft-from-sample', { slug: record.slug }); discardRecovery(); await refreshList(); await display(result); told('saved', result); $('#status').textContent = 'Created a separate draft · review its copy, images and editorial status before publishing'; }
    catch (e) { error(e); }
    finally { busy = false; $('#editing-fields').disabled = false; $('#draft-from-sample').disabled = false; }
  });

  // What the page is told of an entry that was saved: enough to show it in a list without reading the list again.
  function told(kind, result) {
    const data = result?.data ?? {};
    options.onSaved?.({ kind, collection: meta?.collection ?? '', slug: result?.slug ?? '', title: data.title ?? '', status: data.sampleId || data.example ? 'sample' : data.draft === true ? 'draft' : 'published', date: data.starts || data.date || '', url: result?.url ?? '', draft: data.draft === true });
  }
  // Opens a tool, and one of its entries when `slug` names it.
  async function open({ collection = '', slug = '' } = {}) {
    await loadCollection(collection);
    if (!slug || meta?.collection !== activeCollection) return;
    if ([...$('#records').options].some(option => option.value === slug)) { $('#records').value = slug; $('#load').click(); }
    else error(new Error(`There is no ${meta.singular} named ${slug}.`));
  }
  // The page leaves the form: what was typed is let go.
  function leave() { if (dirty) fresh(); discardRecovery(); setDirty(false); }
  // The colours of the Markdown editor: 'light', 'dark' or 'auto' (what the system says), with the host's own colours over them. The editor takes one theme for the page.
  function setTheme(theme = 'auto', colors) {
    window.OverType?.setTheme?.(theme === 'dark' ? 'cave' : theme === 'light' ? 'solar' : theme, colors);
  }
  setTheme(options.theme, options.themeColors);
  // The bar of the sections, with the name of what is open and Close, when the page asks for them (embedded, with `onClose`).
  let barTitle = null;
  if (embedded && typeof options.onClose === 'function') {
    const bar = $('nav[aria-label="Editor sections"]');
    barTitle = document.createElement('h2'); barTitle.className = 'ct-bar-title'; barTitle.textContent = options.title || '';
    const close = document.createElement('button'); close.type = 'button'; close.className = 'ct-close'; close.textContent = 'Close';
    close.addEventListener('click', () => options.onClose());
    bar.prepend(barTitle); bar.append(close);
  }
  const setTitle = text => { if (barTitle) barTitle.textContent = String(text ?? ''); };
  return { open, setTitle, isDirty: () => dirty, isBusy: () => busy, mayLeave, canLeave, leave, error, setTheme, get meta() { return meta; } };
}
