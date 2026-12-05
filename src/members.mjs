import { metadataFields, configureFields, normalizeContent } from './core/content.mjs';
import { InputError } from './core/files.mjs';

// A member (an organisation that belongs to something): its name, the level it belongs at, a logo, a short description for the card and, for its own page, a
// long description and a gallery. It is not an article, so it has no publication date, author or tags. The logo is the entry's marked image (the form says
// "Logo" where the other tools say "Default image"); the other images are the gallery.
export const memberFields = [
  ...metadataFields.filter(field => ['title', 'slug', 'draft'].includes(field.key)).map(field => field.key === 'title' ? { ...field, label: 'Name' } : field),
  { key: 'level', label: 'Membership level', type: 'select', options: [], required: true, section: 'details' },
  { key: 'website', label: 'Website', type: 'url', section: 'details' },
  { key: 'shortDescription', label: 'Short description', type: 'textarea', section: 'text', help: 'Shown on the member’s card.' },
  { key: 'body', label: 'Long description (Markdown)', type: 'markdown', section: 'text', help: 'Shown on the member’s own page. Without it and without a gallery the card has no Read more.' }
];
export const fieldsFor = overrides => configureFields(memberFields, overrides);
export function normalizeMember(raw, body, settings, choices = {}) {
  const data = normalizeContent({ ...raw, timezone: raw.timezone || settings.timezone }, body, { ...settings, collection: 'members', contentType: 'member' }, choices);
  // A member is not dated and has no introduction: the short description is what a page says about it.
  for (const key of ['introduction', 'timezone', 'date', 'author']) delete data[key];
  if (!data.website) delete data.website;
  if (!data.shortDescription) delete data.shortDescription;
  data.description = data.shortDescription || '';
  if (!data.description) delete data.description;
  if (!Object.hasOwn(settings.lookups?.levels ?? {}, data.level)) throw Object.assign(new InputError('Choose a registered membership level.'), { field: 'level' });
  return data;
}

// The members as a page shows them: in groups, one for each level that has a member, in the order the levels give, and in each group by name (capital letters,
// accents and number length do not decide it). A member whose level is not in the registry is in a last group with no label of its own.
const byName = (a, b) => String(a).localeCompare(String(b), 'en', { sensitivity: 'base', numeric: true });
export const sortMembers = items => [...items].sort((a, b) => byName(a.data.title, b.data.title));
export function groupMembers(items, levels = {}, order = Object.keys(levels)) {
  const groups = order.filter(key => Object.hasOwn(levels, key)).map(key => ({ key, label: levels[key].label, showLogo: levels[key].showLogo !== false, logoSize: levels[key].logoSize || 'large', members: [] }));
  const other = { key: '', label: 'Other', showLogo: true, logoSize: 'large', members: [] };
  for (const item of sortMembers(items)) (groups.find(group => group.key === item.data.level) || other).members.push(item);
  return [...groups, other].filter(group => group.members.length);
}
