import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { exists, hash, InputError, isObject, markdown, parent, parseMarkdown, readText, sitePath, slugOf } from './files.mjs';
import { localTime, isDateOnly, isDiscoverable } from './dates.mjs';
import { stageImages } from './media.mjs';
import { markdownImages } from './content.mjs';
import { legacyProductImages, isLegacyOriginal, productImageFields } from './product-images.mjs';
import { refreshSettings } from './registries.mjs';
import { commitOrPlan, lockFor } from './transaction.mjs';

const recordPath = (settings, slug) => `${settings.source}/${settings.folder}/${slugOf(slug)}.md`;
const storageOf = id => hash(id).slice(0, 24);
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

export async function saveRecord(settings, payload, options = {}) {
  if (!isObject(payload) || !isObject(payload.data)) throw new InputError(`Provide ${settings.singular} data.`);
  const release = await lockFor(settings, options);
  const stage = await sitePath(settings.root, `.content-tools/staging/${randomUUID()}`);
  let preserve = false;
  try {
    await mkdir(stage, { recursive: true });
    let previous = null;
    if (payload.originalSlug) {
      try { previous = await readRecord(settings, payload.originalSlug); } catch (e) { if (e.code === 'ENOENT') throw new InputError(`This ${settings.singular} was removed. Reload the list.`, 409); throw e; }
      if (payload.etag !== previous.etag) throw new InputError(`This ${settings.singular} changed after you opened it. Reload before saving.`, 409);
    }
    const merged = { ...(previous ? previous.data : { draft: true }), ...payload.data };
    merged.slug ??= previous?.slug;
    if (previous?.data.sampleId || merged.sampleId) {
      merged.sampleId = previous?.data.sampleId || merged.sampleId;
      merged.example = true; merged.contentStatus = 'example'; merged.noindex = true;
    }
    if (settings.allowDateOnly && isDateOnly(merged.date) && !isDateOnly(previous?.data.date)) throw Object.assign(new InputError('New publication dates need a date and time with a timezone offset.'), { field: 'date' });
    settings = await refreshSettings(settings);
    // An image is not put in the text (it has its own fields). A text that already has some keeps them, so an older entry can still be saved.
    if (markdownImages(payload.body) > markdownImages(previous?.body ?? '')) throw new InputError('Images are not added in the text. Add them with the image fields.');
    const data = settings.normalize(merged, payload.body, settings, payload.timeChoices || {});
    const target = await sitePath(settings.root, recordPath(settings, data.slug));
    if (await exists(target) && previous?.slug !== data.slug) throw new InputError('This slug is already in use. Choose another.', 409);
    if (previous && !previous.data.draft && data.slug !== previous.slug) throw new InputError(`Keep the slug of a published ${settings.singular}. Its public address must stay stable.`, 409);
    data.id = previous?.data.id || randomUUID();
    const storage = storageOf(data.id);
    if (settings.collection === 'products') {
      if (data.relatedProducts?.length) { const ids = new Set((await listRecords(settings)).map(item => item.id)); if (data.relatedProducts.some(id => id === data.id || !ids.has(id))) throw new InputError('Choose existing related products other than this record.'); }
      for (const document of data.documents || []) if (document.url.startsWith('/assets/') && !await exists(await sitePath(settings.root, `${settings.source}${document.url}`))) throw new InputError('A linked local document does not exist.');
    }
    if (settings.collection === 'products' && !payload.images?.length && !previous?.legacyImage) throw new InputError('Add at least one product image.');
    const legacyUntouched = previous?.legacyImage && Array.isArray(payload.images) && previous.images.length === payload.images.length
      && (!payload.heroImage || payload.heroImage === previous.images[0]?.id)
      && payload.images.every((image, index) => image.source === 'existing' && image.id === previous.images[index].id && ['alt', 'caption', 'credit'].every(key => String(image[key] || '') === String(previous.images[index][key] || '')));
    const media = legacyUntouched ? { images: [], heroImage: '' } : await stageImages(settings, previous, payload, storage, stage, { validateOnly: options.dryRun });
    data.images = media.images;
    data.heroImage = media.heroImage;
    const hero = data.images.find(image => image.id === data.heroImage);
    if (hero) { data.image = hero.src; data.imageAlt = hero.alt; }
    else if (previous?.legacyImage) { delete data.images; delete data.heroImage; }
    else { delete data.image; delete data.imageAlt; }
    if (settings.collection === 'products') productImageFields(data, previous);
    if (Buffer.byteLength(markdown({ ...data, updated: (options.now || new Date()).toISOString() }, payload.body)) > 2 * 1024 * 1024) throw new InputError('The text is too large (maximum 2 MB including metadata).');
    if (options.dryRun) return { valid: true, collection: settings.collection, slug: data.slug, url: data.permalink || `${settings.urlPrefix}${data.slug}/`, data, body: payload.body };
    const unchanged = previous && previous.body.trimEnd() === payload.body.trimEnd() && isDeepStrictEqual({ ...previous.data, updated: undefined }, { ...data, updated: undefined });
    if (unchanged) return { ...previous, url: data.permalink || `${settings.urlPrefix}${data.slug}/` };
    data.updated = (options.now || new Date()).toISOString();
    const sourceText = markdown(data, payload.body);
    if (Buffer.byteLength(sourceText) > 2 * 1024 * 1024) throw new InputError('The text is too large (maximum 2 MB including metadata).');
    const source = join(stage, 'record.md'); await writeFile(source, sourceText);
    // Recheck after image processing; an external editor may have saved while a large upload was decoded.
    if (previous && hash(await readText(settings.root, recordPath(settings, previous.slug))) !== previous.etag) throw new InputError('The content changed during this save. Reload before saving.', 409);
    const steps = [
      ...(!legacyUntouched ? [{ from: media.originals, to: await sitePath(settings.root, `${settings.originals}/${storage}`) },
      { from: media.rendered, to: await sitePath(settings.root, `${settings.source}/${settings.media}/${storage}`) }] : []),
      { from: source, to: target }
    ];
    if (options.sourceReport) {
      const report = join(stage, 'sources.json');
      await writeFile(report, JSON.stringify({ schema: 1, recordId: data.id, ...options.sourceReport }, null, 2) + '\n');
      steps.push({ from: report, to: await sitePath(settings.root, `${settings.sources}/${storage}.json`) });
    }
    if (previous && previous.slug !== data.slug) steps.push({ from: null, to: await sitePath(settings.root, recordPath(settings, previous.slug)) });
    await commitOrPlan(settings, steps, stage, options);
    // A plan has not written the file, so the record is read from the text that would be written.
    const saved = options.plan ? await recordFromText(settings, data.slug, sourceText) : await readRecord(settings, data.slug);
    return { ...saved, url: data.permalink || `${settings.urlPrefix}${data.slug}/` };
  } catch (e) { preserve = Boolean(e.keepRecovery); throw e; }
  finally { if (!preserve) await rm(stage, { recursive: true, force: true }); await release(preserve); }
}

// Takes an entry away with what it keeps: its file, its images (the originals and the sizes made from them), the report about it, and, where the site names a
// folder of older numbered originals (`legacyOriginals`), those and their sizes. Nothing is archived: the way back is the site's Git (SCMS: Changes, Restore).
export async function removeRecord(settings, payload, options = {}) {
  if (!isObject(payload)) throw new InputError(`Choose ${settings.singular} to remove.`);
  const slug = slugOf(payload.slug);
  const release = await lockFor(settings, options);
  const stage = await sitePath(settings.root, `.content-tools/staging/${randomUUID()}`);
  let preserve = false;
  try {
    await mkdir(stage, { recursive: true });
    let record;
    try { record = await readRecord(settings, slug); } catch (e) { if (e.code === 'ENOENT') throw new InputError(`This ${settings.singular} was removed already. Reload the list.`, 409); throw e; }
    if (payload.etag !== undefined && payload.etag !== record.etag) throw new InputError(`This ${settings.singular} changed after you opened it. Reload before removing it.`, 409);
    const paths = [recordPath(settings, slug)];
    if (record.data.id) {
      const storage = storageOf(record.data.id);
      paths.push(`${settings.originals}/${storage}`, `${settings.source}/${settings.media}/${storage}`, `${settings.sources}/${storage}.json`);
    }
    if (settings.legacyOriginals) paths.push(`${settings.legacyOriginals}/${slug}`, `${settings.source}/${settings.media}/${slug}`);
    const steps = [];
    for (const path of paths) {
      const to = await sitePath(settings.root, path);
      if (await exists(to)) steps.push({ from: null, to });
    }
    await commitOrPlan(settings, steps, stage, options);
    return { slug, removed: steps.length };
  } catch (e) { preserve = Boolean(e.keepRecovery); throw e; }
  finally { if (!preserve) await rm(stage, { recursive: true, force: true }); await release(preserve); }
}
