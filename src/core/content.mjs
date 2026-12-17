import { InputError, isObject, slugOf } from './files.mjs';
import { timestamp, validZone, isDateOnly } from './dates.mjs';

export const metadataFields = [
  { key: 'title', label: 'Title', type: 'text', section: 'details', required: true },
  { key: 'slug', label: 'Address slug', type: 'text', section: 'details', required: true },
  { key: 'draft', label: 'Draft (excluded from public builds)', type: 'checkbox', section: 'details' },
  { key: 'date', label: 'Publication date and time', type: 'datetime', section: 'details', required: true },
  { key: 'timezone', label: 'Timezone', type: 'text', section: 'details', required: true },
  { key: 'author', label: 'Author or organisation', type: 'text', section: 'details' },
  { key: 'tags', label: 'Tags (comma separated)', type: 'tags', section: 'details' },
  { key: 'titleOnPage', label: 'Title on the page', type: 'select', options: ['show', 'hide'], optionLabels: { show: 'Show', hide: 'Hide' }, emptyLabel: 'Site default', section: 'details', help: 'Whether the page prints the title above the text. Site default is set in the collection’s data file.' },
  { key: 'introOnPage', label: 'Introduction on the page', type: 'select', options: ['show', 'hide'], optionLabels: { show: 'Show', hide: 'Hide' }, emptyLabel: 'Site default', section: 'details', help: 'Whether the page prints the introduction (the card always does). Site default is set in the collection’s data file.' }
];
export const textFields = [
  { key: 'introduction', label: 'Introduction', type: 'textarea', section: 'text', required: true },
  { key: 'body', label: 'Content (Markdown)', type: 'markdown', section: 'text', required: true }
];
const types = new Set(['text', 'textarea', 'markdown', 'checkbox', 'datetime', 'tags', 'url', 'select', 'lines']);
export function configureFields(baseFields, overrides = []) {
  if (!Array.isArray(overrides)) throw new InputError('fields must be an array.');
  const fields = baseFields.map(field => ({ ...field }));
  for (const item of overrides) {
    if (!isObject(item) || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(item.key) || ['constructor', 'prototype', '__proto__', 'images', 'heroImage', 'id', 'permalink', 'contentType', 'readingMinutes', 'importFingerprint', 'sampleId'].includes(item.key)) throw new InputError('Invalid custom field key.');
    const index = fields.findIndex(field => field.key === item.key), base = fields[index] || { section: 'details', type: 'text', label: item.key };
    const field = { ...base, ...item };
    if (!types.has(field.type) || !['details', 'text'].includes(field.section) || (base.required && field.required === false) || (index >= 0 && field.type !== base.type)) throw new InputError(`Invalid definition for ${item.key}.`);
    if (field.type === 'select' && (!Array.isArray(field.options) || !field.options.every(v => typeof v === 'string'))) throw new InputError(`Provide options for ${item.key}.`);
    if (index >= 0) fields[index] = field; else fields.push(field);
  }
  return fields;
}
function list(value, label) {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : value === undefined ? [] : null;
  if (!values || !values.every(item => typeof item === 'string')) throw new InputError(`${label} must contain text values.`);
  return [...new Set(values.map(value => value.trim()).filter(Boolean))];
}
// The images written in a Markdown text: `![alt](address)`, `![alt][name]` and an `<img>` tag. Images belong to the entry's image fields, not to its text.
export const markdownImages = text => (String(text).match(/!\[[^\]]*\]\([^)]*\)|!\[[^\]]*\]\[[^\]]*\]|<img\b/gi) || []).length;

export function normalizeContent(raw, body, settings, choices = {}) {
  if (!isObject(raw) || typeof body !== 'string') throw new InputError('Provide content data and a Markdown body.');
  const data = { ...raw };
  if (settings.allowDateOnly && data.timezone === undefined) data.timezone = settings.timezone;
  data.introduction ||= data.description || '';
  for (const field of settings.fields) {
    try {
    let value = field.key === 'body' ? body : data[field.key] ?? field.default;
    if (field.type === 'checkbox') { if (value !== undefined && typeof value !== 'boolean') throw new InputError(`${field.label} must be a checkbox value.`); continue; }
    if (['tags', 'lines'].includes(field.type)) {
      data[field.key] = list(field.type === 'lines' && typeof value === 'string' ? value.split(/\r?\n/) : value, field.label);
      if (field.required && !data[field.key].length) throw new InputError(`${field.label} is required.`);
      continue;
    }
    if (value !== undefined && typeof value !== 'string') throw new InputError(`${field.label} must be text.`);
    value = value?.trim() || '';
    if (field.required && !value) throw new InputError(`${field.label} is required.`);
    if (value && field.type === 'url') { let u; try { u = new URL(value); } catch {} if (!u || !['http:', 'https:'].includes(u.protocol)) throw new InputError(`${field.label} must be an http or https URL.`); }
    if (value && field.type === 'select' && !field.options.includes(value)) throw new InputError(`Choose an allowed ${field.label}.`);
    if (field.key !== 'body') data[field.key] = value;
    } catch (error) { error.field = field.key; throw error; }
  }
  try { data.slug = slugOf(data.slug); } catch (error) { error.field = 'slug'; throw error; }
  data.timezone = validZone(data.timezone || settings.timezone);
  for (const field of settings.fields.filter(field => field.type === 'datetime')) {
    if (field.key === 'date' && settings.allowDateOnly && /^\d{4}-\d\d-\d\d$/.test(data.date || '')) {
      if (!isDateOnly(data.date)) throw Object.assign(new InputError('Publication date: invalid calendar date.'), { field: 'date' });
      continue;
    }
    if (data[field.key]) data[field.key] = timestamp(data[field.key], data.timezone, field.key, choices[field.key]);
  }
  data.tags = [...new Set([settings.collection, ...list(data.tags, 'Tags')])];
  data.contentType = settings.contentType;
  // Empty means the site default: leave it out of the entry's file.
  for (const key of ['titleOnPage', 'introOnPage']) if (!data[key]) delete data[key];
  data.description = data.introduction;
  return data;
}
