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
  if (multiline) label.classList.add('wide');
  if (field.type === 'checkbox') {
    label.classList.add('checkbox');
    label.prepend(el);
  } else if (!markdown) label.append(el);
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

function drawField(field, onInput) {
  const markdown = field.type === 'markdown' && typeof window.OverType === 'function';
  const label = document.createElement(markdown ? 'div' : 'label');
  if (!markdown) label.textContent = field.label;
  const el = fieldControl(field, label);
  const message = document.createElement('small');
  message.className = 'field-error';
  message.id = `error-${field.key}`;
  label.append(message);
  if (field.help) {
    const help = document.createElement('small');
    help.textContent = field.help;
    label.append(help);
  }
  el.addEventListener('input', () => onInput(field, el));
  return { label, el };
}

export function renderFields(meta, $, controls, onInput) {
  const advanced = meta.productActions ? optionalDetails($) : undefined;
  const drawn = new Map();
  for (const field of meta.fields) {
    const { label, el } = drawField(field, onInput);
    controls.set(field.key, el);
    drawn.set(field.key, label);
    // The box under the introduction sits on the introduction's own title row, at the right.
    if (field.key === 'introOnPage' && drawn.has('introduction') && drawn.get('introduction').isConnected) {
      const host = drawn.get('introduction'), wrap = document.createElement('div');
      wrap.className = 'wide with-toggle';
      label.classList.add('toggle');
      host.replaceWith(wrap);
      wrap.append(host, label);
      continue;
    }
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
