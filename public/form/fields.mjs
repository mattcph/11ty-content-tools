import { markdownEditor } from './markdown-editor.mjs';

function fieldControl(field, label) {
  const markdown = field.type === 'markdown' && typeof window.OverType === 'function';
  const multiline = ['textarea', 'markdown', 'lines'].includes(field.type);
  const el = markdown ? markdownEditor(field, label)
    : document.createElement(multiline ? 'textarea' : field.type === 'select' ? 'select' : 'input');
  el.id = `field-${field.key}`;
  el.name = field.key;
  if (el.tagName === 'INPUT') el.type = ({ checkbox: 'checkbox', datetime: 'datetime-local', url: 'url' })[field.type] || 'text';
  if (field.type === 'select') {
    el.append(new Option('Choose', ''));
    for (const value of field.options) el.append(new Option(field.optionLabels?.[value] || value, value));
  }
  if (field.type === 'markdown' && !markdown) el.dataset.markdown = '';
  if (multiline && label) label.classList.add('wide');
  if (field.type === 'checkbox') {
    label.classList.add('checkbox');
    label.prepend(el);
  } else if (!markdown && label) label.append(el);
  el.required = Boolean(field.required);
  return el;
}

function optionalDetails($) {
  const advanced = document.createElement('details');
  advanced.className = 'wide';
  const summary = document.createElement('summary');
  summary.textContent = 'Optional details and address';
  const group = document.createElement('div');
  group.className = 'fields';
  advanced.append(summary, group);
  $('#details > .fields').append(advanced);
  return advanced;
}

function drawField(field, onInput, toggleField) {
  if (toggleField) return drawFieldWithToggle(field, toggleField, onInput);
  const markdown = field.type === 'markdown' && typeof window.OverType === 'function';
  const label = document.createElement(markdown ? 'div' : 'label');
  if (!markdown) label.textContent = field.label;
  const el = fieldControl(field, label);
  const message = document.createElement('small');
  message.className = 'field-error';
  message.id = `error-${field.key}`;
  const notes = [message];
  if (field.help) {
    const help = document.createElement('small');
    help.textContent = field.help;
    notes.push(help);
  }
  el.addEventListener('input', () => onInput(field, el));
  // A checkbox is its own label (the box and its words on one row); its error and help go under that row, not in it.
  if (field.type === 'checkbox') {
    const block = document.createElement('div');
    block.className = 'checkbox-field';
    block.append(label, ...notes);
    return { label: block, box: label, el, notes };
  }
  label.append(...notes);
  return { label, el };
}

// A field with a checkbox that says `beside` it: one block of a header row (the field's label, the checkbox at the right) over the text box.
function drawFieldWithToggle(field, toggleField, onInput) {
  const toggle = drawField(toggleField, onInput);
  const wrap = document.createElement('div');
  const head = document.createElement('div');
  const title = document.createElement('label');
  const el = fieldControl(field, null);
  const message = document.createElement('small');
  wrap.className = 'wide with-toggle';
  head.className = 'field-head';
  title.htmlFor = el.id;
  title.textContent = field.label;
  message.className = 'field-error';
  message.id = `error-${field.key}`;
  head.append(title, toggle.box);
  wrap.append(head, el, message, ...toggle.notes);
  el.addEventListener('input', () => onInput(field, el));
  return { label: wrap, el, toggleEl: toggle.el };
}

// Field data from an older Content Tools does not say `beside`: the introduction's box is placed the same way.
const besideDefaults = { introOnPage: 'introduction' };
const besideOf = field => field.beside ?? besideDefaults[field.key];

export function renderFields(meta, $, controls, onInput) {
  const advanced = meta.productActions ? optionalDetails($) : undefined;
  const hosted = key => meta.fields.some(field => field.key === key);
  const toggles = new Map(meta.fields.filter(field => besideOf(field) && hosted(besideOf(field))).map(field => [besideOf(field), field]));
  for (const field of meta.fields) {
    if (toggles.get(besideOf(field)) === field) continue;
    const toggle = toggles.get(field.key);
    const { label, el, toggleEl } = drawField(field, onInput, toggle);
    controls.set(field.key, el);
    if (toggle) controls.set(toggle.key, toggleEl);
    const optional = advanced && ['slug', 'date', 'timezone', 'author', 'tags', 'website'].includes(field.key);
    (optional ? advanced.querySelector('.fields') : $(`#${field.section} > .fields`)).append(label);
  }
  if (advanced) $('#details > .fields').append(advanced);
}

export function dataFromFields(meta, record, controls) {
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
