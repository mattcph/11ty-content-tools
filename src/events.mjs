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

// The events of a listing page, as of the build. An event is over once its end has passed; one with no end stays upcoming for a day after it starts.
// Upcoming events run soonest first, the archive most recent first. A static site shows the split of its last build, so rebuild it on a schedule.
const DAY = 86_400_000;
export function eventsView(items, view = 'upcoming', now = Date.now()) {
  const ends = item => { const end = Date.parse(item.data.ends), start = Date.parse(item.data.starts); return Number.isFinite(end) ? end : start + DAY; };
  const start = item => Date.parse(item.data.starts) || 0;
  return view === 'archive'
    ? (items || []).filter(item => ends(item) < now).sort((a, b) => start(b) - start(a))
    : (items || []).filter(item => !(ends(item) < now)).sort((a, b) => start(a) - start(b));
}
