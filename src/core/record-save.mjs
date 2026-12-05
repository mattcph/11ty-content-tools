import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { exists, hash, InputError, isObject, markdown, readText, sitePath } from './files.mjs';
import { isDateOnly } from './dates.mjs';
import { stageImages } from './media.mjs';
import { markdownImages } from './content.mjs';
import { productImageFields } from './product-images.mjs';
import { refreshSettings } from './registries.mjs';
import { assertNoPendingWrite, commitOrPlan, withWriteStage } from './transaction.mjs';
import { readRecord, recordFromText, listRecords } from './record-reader.mjs';
import { recordPath, storageOf } from './record-paths.mjs';

export async function saveRecord(settings, payload, options = {}) {
  if (!isObject(payload) || !isObject(payload.data)) throw new InputError(`Provide ${settings.singular} data.`);
  const save = async stage => {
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
  };
  if (options.dryRun) {
    await assertNoPendingWrite(settings);
    return save(null);
  }
  return withWriteStage(settings, save, options);
}

