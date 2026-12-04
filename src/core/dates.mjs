import { InputError } from './files.mjs';

const parts = (date, zone) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
}).formatToParts(new Date(date)).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
export function localTime(date, zone) {
  const p = parts(date, zone); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function validZone(zone) {
  try { parts(0, zone); return zone; } catch { throw new InputError('Choose a valid IANA timezone, such as Europe/Copenhagen.'); }
}
const offsetAt = (time, zone) => {
  const p = parts(time, zone);
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - time) / 60000;
};
function withOffset(time, zone) {
  const offset = offsetAt(time, zone), absolute = Math.abs(offset);
  return `${localTime(time, zone)}:00${offset < 0 ? '-' : '+'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
}
// Explicit offsets round-trip untouched. For local times, check the zone's candidate offsets rather than silently shifting DST gaps.
export function timestamp(value, zone, field = 'date', choice = '') {
  if (typeof value !== 'string') throw new InputError(`${field}: choose a date and time.`);
  const calendar = /^(\d{4}-\d\d-\d\dT\d\d:\d\d)(?::(\d\d))?/.exec(value);
  if (calendar) {
    const literal = `${calendar[1]}:${calendar[2] || '00'}`;
    const check = Date.parse(literal + 'Z');
    if (!Number.isFinite(check) || new Date(check).toISOString().slice(0, 19) !== literal) throw new InputError(`${field}: this calendar date or time is invalid.`);
  }
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value))) return value;
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(value);
  if (!match) throw new InputError(`${field}: use a date and time, including an offset when entering a timestamp by hand.`);
  validZone(zone);
  const local = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]);
  const offsets = [...new Set([-2, 0, 2].map(days => offsetAt(local + days * 86400000, zone)))];
  const candidates = offsets.map(offset => local - offset * 60000).filter(time => localTime(time, zone) === value).sort((a, b) => a - b).map(time => withOffset(time, zone));
  if (!candidates.length) throw new InputError(`${field}: this local time does not exist in ${zone}. Choose another time.`);
  if (candidates.length > 1) {
    if (candidates.includes(choice)) return choice;
    throw new InputError(`${field}: this time occurs twice in ${zone}. Choose its UTC offset.`, 400, { [field]: candidates });
  }
  return candidates[0];
}
export function publicationTime(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d(?:$|T.*(?:Z|[+-]\d\d:\d\d)$)/.test(value)) return NaN;
  return Date.parse(value);
}
export function isPublic(data, now = Date.now()) {
  const date = data.date === undefined ? -Infinity : publicationTime(data.date);
  return !data.sampleId && !data.draft && data.published !== false && !data.example && !['example', 'placeholder', 'draft'].includes(data.contentStatus) && Number.isFinite(date === -Infinity ? 0 : date) && date <= now;
}
export const isDiscoverable = (data, now) => isPublic(data, now) && !data.noindex && !/\bnoindex\b/i.test(String(data.robots || ''));

// Date-only precision is retained for sites opting into legacy editorial support.
export function isDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}
export function isLegacyReview(settings, data, slug) {
  return settings.legacyReviewSlugs?.includes(slug) && data.contentStatus === 'placeholder'
    && !data.sampleId && !data.example && !data.draft && data.published !== false
    && isPublic({ ...data, contentStatus: undefined });
}

// The date as a page shows it. `long` is "4 December 2026" (with the time when there is one), `iso` is "2026-12-04" (with " 14:30").
// A value that is only a date has no time or zone to apply.
export const dateFormats = ['long', 'iso'];
export function formatDate(value, zone, style = 'long') {
  const dateOnly = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value);
  if (style === 'iso') {
    const p = parts(new Date(value), dateOnly ? 'UTC' : zone), day = `${p.year}-${p.month}-${p.day}`;
    return dateOnly ? day : `${day} ${p.hour}:${p.minute}`;
  }
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', ...(dateOnly ? { timeZone: 'UTC' } : { timeStyle: 'short', timeZone: zone }) }).format(new Date(value));
}
