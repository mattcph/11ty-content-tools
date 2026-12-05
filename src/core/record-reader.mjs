import { readFile, readdir } from 'node:fs/promises';
import { exists, hash, InputError, parseMarkdown, readText, sitePath } from './files.mjs';
import { localTime, isDateOnly, isDiscoverable } from './dates.mjs';
import { legacyProductImages, isLegacyOriginal } from './product-images.mjs';
import { recordPath, storageOf } from './record-paths.mjs';

export async function readRecord(settings, slug) {
  return recordFromText(settings, slug, await readText(settings.root, recordPath(settings, slug)));
}
// A record as it reads from its file's text (what is saved is read the same way, before it is written).
export async function recordFromText(settings, slug, text) {
  const { data, body } = parseMarkdown(text);
  if (data.contentType && data.contentType !== settings.contentType) throw new InputError('This record belongs to a different content type. Choose its matching collection.');
  const form = { ...data, slug, introduction: data.introduction || data.description || '', timezone: data.timezone || settings.timezone, draft: data.draft ?? false };
  const dateOnly = settings.allowDateOnly && isDateOnly(form.date) ? ['date'] : [];
  for (const field of settings.fields.filter(field => field.type === 'datetime')) {
    if (dateOnly.includes(field.key)) continue;
    if (form[field.key]) form[field.key] = localTime(form[field.key], form.timezone);
  }
  return { slug, data, form, body, dateOnly, etag: hash(text), legacyImage: Boolean(data.image && !Array.isArray(data.images)), images: Array.isArray(data.images) ? data.images.map(image => ({ ...image, source: 'existing' })) : await legacyProductImages(settings, slug, data) };
}
export async function listRecords(settings) {
  const folder = await sitePath(settings.root, `${settings.source}/${settings.folder}`);
  if (!await exists(folder)) return [];
  const files = await readdir(folder, { withFileTypes: true });
  const records = [];
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.md')) continue;
    const slug = file.name.slice(0, -3);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) continue;
    const { data } = parseMarkdown(await readText(settings.root, recordPath(settings, slug)));
    if (data.contentType && data.contentType !== settings.contentType) continue;
    records.push({ id: data.id || '', slug, title: data.title || slug, level: data.level || '', manufacturer: data.manufacturer || '', productType: data.productType || '', status: data.status || '', sample: Boolean(data.sampleId || data.example || data.contentStatus === 'example'), sampleId: data.sampleId || '', public: isDiscoverable(data), starts: data.starts || '', date: data.date || '', draft: data.draft ?? false, permalink: data.permalink || '' });
  }
  const levels = settings.lookups?.levelOrder ?? [], place = level => { const at = levels.indexOf(level); return at < 0 ? levels.length : at; };
  if (settings.collection === 'members') return records.sort((a, b) => place(a.level) - place(b.level) || a.title.localeCompare(b.title, 'en', { sensitivity: 'base', numeric: true }));
  return records.sort((a, b) => settings.sortField === 'title' ? a.title.localeCompare(b.title) : Date.parse(b[settings.sortField]) - Date.parse(a[settings.sortField]) || a.title.localeCompare(b.title));
}
export async function imageBytes(settings, slug, imageId, variant) {
  const record = await readRecord(settings, slug), image = record.images.find(image => image.id === imageId);
  if (!image?.original || (!(record.data.id && image.original.startsWith(`${settings.originals}/${storageOf(record.data.id)}/`)) && !isLegacyOriginal(settings, record, image))) throw new InputError('Image not found.', 404);
  if (variant === 'card' && record.data.id && image.card?.startsWith(`${settings.mediaUrl}${storageOf(record.data.id)}/`)) return readFile(await sitePath(settings.root, `${settings.source}/${settings.media}/${image.card.slice(settings.mediaUrl.length)}`));
  return readFile(await sitePath(settings.root, image.original));
}

