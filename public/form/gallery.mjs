// Owns the current gallery and its preview URLs; the form owns requests that make it busy.
export function createGallery({ $, meta, record, request, changed, review, error }) {
  let images = [], hero = '';
  const imageObserver = new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) { imageObserver.unobserve(entry.target); loadPreview(entry.target); } }, { rootMargin: '200px' });
  async function loadPreview(preview) {
    const image = images.find(image => (image.id || image.clientId) === preview.dataset.imageId);
    if (!image || image.preview || !record()) return;
    try {
      const stored = await request(`/api/image?slug=${encodeURIComponent(record().slug)}&id=${encodeURIComponent(image.id)}&variant=card`);
      const url = URL.createObjectURL(/\.svg$/i.test(image.src || '') ? new Blob([stored], { type: 'image/svg+xml' }) : stored);
      if (!images.includes(image)) { URL.revokeObjectURL(url); return; }
      image.preview = url; blobs.add(url); preview.src = url;
    } catch (e) { error(e); }
  }
  const blobs = new Set();
  function redraw() {
    changed();
    render();
  }

  function imageFields(image, index, preview) {
    const fields = document.createElement('div');
    fields.className = 'image-fields';
    const name = document.createElement('p');
    name.className = 'image-name';
    name.textContent = image.name || `Image ${index + 1}`;
    fields.append(name);
    for (const [key, text] of [['alt', 'Alt text'], ['caption', 'Caption'], ['credit', 'Credit']]) {
      const label = document.createElement('label');
      label.textContent = text;
      const input = document.createElement('input');
      input.value = image[key] || '';
      if (key === 'alt') { input.required = true; input.dataset.alt = ''; }
      input.addEventListener('input', () => {
        image[key] = input.value;
        if (key === 'alt') preview.alt = input.value;
        changed();
      });
      label.append(input);
      fields.append(label);
    }
    return fields;
  }

  function defaultChoice(image) {
    const label = document.createElement('label');
    label.className = 'checkbox';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'default-image';
    radio.checked = hero === (image.id || image.clientId);
    radio.addEventListener('change', () => { hero = image.id || image.clientId; redraw(); });
    label.append(radio, meta().logo ? 'Logo' : 'Default image');
    return label;
  }

  function imageActions(image, index) {
    const actions = document.createElement('div');
    actions.className = 'image-actions';
    for (const [text, offset] of [['Up', -1], ['Down', 1]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.disabled = index + offset < 0 || index + offset >= images.length;
      button.addEventListener('click', () => {
        [images[index], images[index + offset]] = [images[index + offset], images[index]];
        redraw();
      });
      actions.append(button);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      images.splice(index, 1);
      if (hero === (image.id || image.clientId)) hero = images[0]?.id || images[0]?.clientId || '';
      redraw();
    });
    actions.append(remove);
    return actions;
  }

  function drawImage(image, index) {
    const row = document.createElement('div');
    row.className = 'image-row';
    row.draggable = true;
    row.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-content-image', String(index)); });
    row.addEventListener('dragover', e => e.preventDefault());
    row.addEventListener('drop', e => {
      const value = e.dataTransfer.getData('application/x-content-image');
      if (!value) return;
      e.preventDefault();
      e.stopPropagation();
      const from = Number(value);
      if (!Number.isInteger(from) || from < 0 || from >= images.length) return;
      images.splice(index, 0, images.splice(from, 1)[0]);
      redraw();
    });
    const preview = document.createElement('img');
    if (image.preview) preview.src = image.preview;
    else { preview.dataset.imageId = image.id; imageObserver.observe(preview); }
    preview.loading = 'lazy';
    preview.alt = image.alt || '';
    row.append(preview);
    const fields = imageFields(image, index, preview);
    fields.append(defaultChoice(image), imageActions(image, index));
    row.append(fields);
    return row;
  }
  function render() {
    imageObserver.disconnect();
    $('#image-list').replaceChildren();
    images.forEach((image, index) => $('#image-list').append(drawImage(image, index)));
    review();
  }
  function dispose() {
    for (const url of blobs) URL.revokeObjectURL(url);
    blobs.clear();
  }
  return {
    get images() { return images; },
    get hero() { return hero; },
    snapshot: () => images.map(({ preview, ...image }) => image),
    dispose,
    clear() { dispose(); images = []; hero = ''; },
    load(found) { images = found.images.map(image => ({ ...image })); hero = found.data.heroImage || images[0]?.id || ''; },
    restore(saved) { images = saved.images.map(image => ({ ...image, ...(image.source === 'new' ? { preview: `data:image/*;base64,${image.data}` } : {}) })); hero = saved.hero; },
    async add(files) {
      files = [...files]; if (files.length + images.length > meta().maxImages) throw new Error(`Choose at most ${meta().maxImages} images.`);
      for (const file of files) {
        if (file.size > meta().imageBytes) throw new Error('Images must be at most 10 MB each.');
        const url = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
        const clientId = crypto.randomUUID(); images.push({ source: 'new', clientId, name: file.name, data: url.split(',')[1], preview: url, alt: '', caption: '', credit: '' }); hero ||= clientId;
      }
    },
    render
  };
}
