import { InputError } from './core/files.mjs';
import { metadataFields, textFields, configureFields, normalizeContent } from './core/content.mjs';
export { isPublic } from './core/dates.mjs';

export const eventFields = [
  ...metadataFields,
  { key: 'starts', label: 'Starts', type: 'datetime', section: 'details', required: true },
  { key: 'ends', label: 'Ends', type: 'datetime', section: 'details' },
  { key: 'location', label: 'Location or online venue', type: 'text', section: 'details', required: true },
  { key: 'registrationUrl', label: 'Registration link', type: 'url', section: 'details' },
  ...textFields
];
export const fieldsFor = overrides => configureFields(eventFields, overrides);
export function normalizeEvent(raw, body, settings, choices = {}) {
  const data = normalizeContent(raw, body, { ...settings, collection: 'events', contentType: 'event' }, choices);
  if (data.ends && Date.parse(data.ends) < Date.parse(data.starts)) throw new InputError('The end must be at or after the start.');
  return data;
}
