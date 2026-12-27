import { metadataFields, configureFields, normalizeContent } from './core/content.mjs';
import { InputError, isObject } from './core/files.mjs';

export const productFields = [
  ...metadataFields.map(field => field.key === 'date' ? { ...field, required: false } : field),
  { key: 'manufacturer', label: 'Manufacturer', type: 'select', options: [], required: true, section: 'details' },
  { key: 'productType', label: 'Product type', type: 'select', options: [], required: true, section: 'details' },
  { key: 'status', label: 'Product status', type: 'select', options: [], required: true, section: 'details', help: 'Lifecycle status is independent of draft or publication state.' },
  { key: 'website', label: 'Product website', type: 'url', section: 'details' },
  { key: 'shortDescription', label: 'Short description', type: 'textarea', required: true, section: 'text' },
  { key: 'highlights', label: 'Highlights (one per line)', type: 'lines', section: 'text' },
  { key: 'body', label: 'Long description (Markdown)', type: 'markdown', required: true, section: 'text' }
];
export const fieldsFor = overrides => configureFields(productFields, overrides);
export function normalizeProduct(raw, body, settings, choices = {}) {
  if (!isObject(raw)) throw new InputError('Provide product data.');
  const data = normalizeContent({ ...raw, timezone: raw.timezone || settings.timezone }, body, { ...settings, collection: 'products', contentType: 'product' }, choices);
  // The source product contract keeps long descriptions only in the Markdown body.
  delete data.introduction; delete data.description;
  if (!data.date) delete data.date;
  if (!data.website) delete data.website;
  data.example ??= false;
  if (typeof data.example !== 'boolean') throw new InputError('example must be true or false.');
  for (const key of ['featured']) if (data[key] !== undefined && typeof data[key] !== 'boolean') throw new InputError(`${key} must be true or false.`);
  for (const [key, fields] of [['specifications', ['label', 'value']], ['documents', ['title', 'url']]]) {
    if (data[key] !== undefined && (!Array.isArray(data[key]) || data[key].some(item => !isObject(item) || fields.some(field => typeof item[field] !== 'string' || !item[field].trim())))) throw new InputError(`${key} must contain ${fields.join(' and ')} text values.`);
  }
  for (const item of data.documents || []) {
    let url; try { url = new URL(item.url); } catch {}
    if (!(url && ['http:', 'https:'].includes(url.protocol)) && !/^\/assets\/(?!.*(?:\.\.|[?#\\]))[^\s]+$/.test(item.url)) throw new InputError('Document URLs must use HTTP(S) or a local /assets/ path.');
  }
  if (data.relatedProducts !== undefined && (!Array.isArray(data.relatedProducts) || data.relatedProducts.some(id => typeof id !== 'string' || !id.trim()) || new Set(data.relatedProducts).size !== data.relatedProducts.length)) throw new InputError('Related products must contain distinct IDs.');
  if (data.compatibilityNotes !== undefined && typeof data.compatibilityNotes !== 'string') throw new InputError('Compatibility information must be text.');
  for (const [field, registry] of [['manufacturer', 'manufacturers'], ['productType', 'productTypes'], ['status', 'statuses']]) {
    if (!Object.hasOwn(settings.lookups[registry], data[field])) throw new InputError(`Choose a registered ${field}.`);
  }
  return data;
}
