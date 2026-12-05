import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { exists, hash, InputError, isObject, markdown, readText, sitePath } from './files.mjs';
import { isDateOnly } from './dates.mjs';
import { markdownImages } from './content.mjs';
import { refreshSettings } from './registries.mjs';
import { assertNoPendingWrite, commitOrPlan, withWriteStage } from './transaction.mjs';
import { readRecord, recordFromText } from './record-reader.mjs';
import { recordPath, storageOf } from './record-paths.mjs';
import { applyRecordMedia, stageRecordMedia } from './record-media.mjs';
import { validateProductSave } from './product-save.mjs';

async function previousRecord(settings, payload) {
  let previous;
  try { previous = await readRecord(settings, payload.originalSlug); }
  catch (error) {
    if (error.code === 'ENOENT') throw new InputError(`This ${settings.singular} was removed. Reload the list.`, 409);
    throw error;
  }
  if (payload.etag !== previous.etag) throw new InputError(`This ${settings.singular} changed after you opened it. Reload before saving.`, 409);
  return previous;
}

function mergeRecordData(previous, input) {
  const merged = { ...(previous ? previous.data : { draft: true }), ...input };
  merged.slug ??= previous?.slug;
  if (previous?.data.sampleId || merged.sampleId) {
    merged.sampleId = previous?.data.sampleId || merged.sampleId;
    merged.example = true;
    merged.contentStatus = 'example';
    merged.noindex = true;
  }
  return merged;
}

async function recordTarget(settings, data, previous) {
  const target = await sitePath(settings.root, recordPath(settings, data.slug));
  if (await exists(target) && previous?.slug !== data.slug) throw new InputError('This slug is already in use. Choose another.', 409);
  if (previous && !previous.data.draft && data.slug !== previous.slug) throw new InputError(`Keep the slug of a published ${settings.singular}. Its public address must stay stable.`, 409);
  return target;
}

async function prepareRecord(settings, payload) {
  const previous = payload.originalSlug ? await previousRecord(settings, payload) : null;
  const merged = mergeRecordData(previous, payload.data);
  if (settings.allowDateOnly && isDateOnly(merged.date) && !isDateOnly(previous?.data.date)) {
    throw Object.assign(new InputError('New publication dates need a date and time with a timezone offset.'), { field: 'date' });
  }
  settings = await refreshSettings(settings);
  // Existing inline images can stay; new images must use the media fields.
  if (markdownImages(payload.body) > markdownImages(previous?.body ?? '')) throw new InputError('Images are not added in the text. Add them with the image fields.');
  const data = settings.normalize(merged, payload.body, settings, payload.timeChoices || {});
  const target = await recordTarget(settings, data, previous);
  data.id = previous?.data.id || randomUUID();
  return { settings, previous, data, target, storage: storageOf(data.id) };
}

function recordText(data, body) {
  const text = markdown(data, body);
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw new InputError('The text is too large (maximum 2 MB including metadata).');
  return text;
}

const recordUrl = (settings, data) => data.permalink || `${settings.urlPrefix}${data.slug}/`;
const unchanged = (previous, data, body) => previous && previous.body.trimEnd() === body.trimEnd()
  && isDeepStrictEqual({ ...previous.data, updated: undefined }, { ...data, updated: undefined });

async function stageReport(settings, data, storage, stage, report) {
  const from = join(stage, 'sources.json');
  await writeFile(from, JSON.stringify({ schema: 1, recordId: data.id, ...report }, null, 2) + '\n');
  return { from, to: await sitePath(settings.root, `${settings.sources}/${storage}.json`) };
}

async function stageRecordSave(prepared, media, body, stage, options) {
  const { settings, previous, data, target, storage } = prepared;
  data.updated = (options.now || new Date()).toISOString();
  const sourceText = recordText(data, body);
  const source = join(stage, 'record.md');
  await writeFile(source, sourceText);
  // Keep the revision check after media processing and source staging, immediately before assembling commit steps.
  if (previous && hash(await readText(settings.root, recordPath(settings, previous.slug))) !== previous.etag) {
    throw new InputError('The content changed during this save. Reload before saving.', 409);
  }
  const steps = [];
  if (media.kind === 'replace') {
    steps.push({ from: media.originals, to: await sitePath(settings.root, `${settings.originals}/${storage}`) });
    steps.push({ from: media.rendered, to: await sitePath(settings.root, `${settings.source}/${settings.media}/${storage}`) });
  }
  steps.push({ from: source, to: target });
  if (options.sourceReport) steps.push(await stageReport(settings, data, storage, stage, options.sourceReport));
  if (previous && previous.slug !== data.slug) steps.push({ from: null, to: await sitePath(settings.root, recordPath(settings, previous.slug)) });
  return { sourceText, steps };
}

async function saveInStage(initialSettings, payload, stage, options) {
  const prepared = await prepareRecord(initialSettings, payload);
  const { settings, previous, data, storage } = prepared;
  if (settings.collection === 'products') await validateProductSave(settings, data, payload, previous);
  const media = await stageRecordMedia(settings, previous, payload, storage, stage, options.dryRun);
  applyRecordMedia(settings, data, previous, media);
  recordText({ ...data, updated: (options.now || new Date()).toISOString() }, payload.body);
  if (options.dryRun) return { valid: true, collection: settings.collection, slug: data.slug, url: recordUrl(settings, data), data, body: payload.body };
  if (unchanged(previous, data, payload.body)) return { ...previous, url: recordUrl(settings, data) };
  const { sourceText, steps } = await stageRecordSave(prepared, media, payload.body, stage, options);
  await commitOrPlan(settings, steps, stage, options);
  // A plan has not written the file; construct its response from the same text a commit writes.
  const saved = options.plan ? await recordFromText(settings, data.slug, sourceText) : await readRecord(settings, data.slug);
  return { ...saved, url: recordUrl(settings, data) };
}

export async function saveRecord(settings, payload, options = {}) {
  if (!isObject(payload) || !isObject(payload.data)) throw new InputError(`Provide ${settings.singular} data.`);
  if (options.dryRun) {
    await assertNoPendingWrite(settings);
    return saveInStage(settings, payload, null, options);
  }
  return withWriteStage(settings, stage => saveInStage(settings, payload, stage, options), options);
}
