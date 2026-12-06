import { readState, writeState, matches, optionHasResults } from './search-core.js';
const form = document.querySelector('#product-filters');
const count = document.querySelector('#product-count');
const grid = document.querySelector('#product-grid');
const linkList = document.querySelector('#product-link-list');
const empty = document.querySelector('#product-empty');
const error = document.querySelector('#product-error');
const keys = ['q', 'manufacturer', 'type', 'status'];
// Values are written with textContent, which needs no escaping. This only turns a missing value into ''.
const text = value => String(value ?? '');

function card(record) {
  const article = document.createElement('article');
  article.className = 'product-card ct-card';
  article.dataset.productId = record.id;

  const imageLink = document.createElement('a');
  imageLink.className = 'product-card-image ct-card-media ct-card-media-contain';
  imageLink.tabIndex = -1;
  imageLink.setAttribute('aria-hidden', 'true');
  imageLink.href = record.url;
  const image = document.createElement('img');
  image.src = record.cardImage;
  image.alt = '';
  image.width = Number(record.cardImageWidth || 640);
  image.height = Number(record.cardImageHeight || 400);
  image.loading = 'lazy';
  imageLink.append(image);

  const body = document.createElement('div');
  body.className = 'card-body ct-card-body';
  const eyebrow = document.createElement('p');
  eyebrow.className = 'eyebrow ct-eyebrow';
  eyebrow.textContent = text(record.manufacturerName);

  const heading = document.createElement('h2');
  heading.className = 'ct-card-title';
  const headingLink = document.createElement('a');
  headingLink.href = record.url;
  headingLink.textContent = text(record.name);
  heading.append(headingLink);

  const meta = document.createElement('p');
  meta.className = 'ct-meta';
  meta.textContent = `${text(record.typeName)} · ${text(record.statusLabel || record.status)}`;
  const strap = document.createElement('p');
  strap.className = 'ct-card-text';
  strap.textContent = text(record.description);

  const more = document.createElement('p');
  more.className = 'ct-more';
  const moreLink = document.createElement('a');
  moreLink.href = record.url;
  moreLink.append('Read more');
  const hidden = document.createElement('span');
  hidden.className = 'ct-visually-hidden';
  hidden.textContent = ` about ${text(record.name)}`;
  moreLink.append(hidden);
  more.append(moreLink);
  body.append(eyebrow, heading, meta, strap, more);
  article.append(imageLink, body);
  return article;
}

try {
  const response = await fetch(form.dataset.catalog);
  if (!response.ok) throw new Error('Index unavailable');
  const index = await response.json();
  if (!Array.isArray(index)) throw new Error('Incomplete index');
  const records = index.filter(record => record?.id && record?.url);
  if (!records.length) throw new Error('Empty index');

  function stateFromForm() { return Object.fromEntries(keys.map(key => [key, form.elements.namedItem(key).value])); }
  function restore() {
    const state = readState(new URLSearchParams(location.search));
    for (const key of keys) {
      const input = form.elements.namedItem(key);
      // Preserve unknown shared filter values as visible options (zero matches).
      if (input.tagName === 'SELECT' && ![...input.options].some(o => o.value === state[key])) {
        input.add(new Option(`Unknown: ${state[key]}`, state[key]));
      }
      input.value = state[key];
    }
    render(false);
  }
  function updateOptions(state) {
    for (const key of ['manufacturer', 'type', 'status']) {
      const select = form.elements.namedItem(key);
      for (const option of select.options) {
        option.disabled = option.value !== select.value
          && !optionHasResults(records, state, key, option.value);
      }
    }
  }
  function render(updateURL) {
    const state = stateFromForm();
    updateOptions(state);
    const visible = records.filter(record => matches(record, state));
    grid.replaceChildren(...visible.map(card));
    count.textContent = `${visible.length} of ${records.length} products`;
    empty.hidden = visible.length > 0;
    if (updateURL) {
      const url = new URL(location.href);
      url.search = writeState(state, url.searchParams).toString();
      if (url.href !== location.href) history.pushState(null, '', url);
    }
  }
  let debounce;
  form.addEventListener('input', event => {
    if (event.target.name !== 'q') return;
    clearTimeout(debounce); debounce = setTimeout(() => render(true), 250);
  });
  form.addEventListener('change', () => { clearTimeout(debounce); render(true); });
  form.addEventListener('submit', event => { event.preventDefault(); clearTimeout(debounce); render(true); });
  form.addEventListener('reset', () => {
    clearTimeout(debounce);
    // Reset events precede the browser's default reset action.
    setTimeout(() => render(true), 0);
  });
  window.addEventListener('popstate', () => { clearTimeout(debounce); restore(); });
  restore();
  form.hidden = false;
  grid.hidden = false;
  linkList.hidden = true;
} catch {
  // Product links remain available when enhancement fails.
  form.hidden = true; empty.hidden = true;
  grid.hidden = true;
  linkList.hidden = false;
  count.textContent = `${linkList.querySelectorAll('li').length} products`;
  error.textContent = 'Search is unavailable. Product links remain available below.';
  error.hidden = false;
}
