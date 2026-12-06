import { exists, InputError, isObject, sitePath, slugOf } from './files.mjs';
import { readRecord } from './record-reader.mjs';
import { recordFiles } from './record-paths.mjs';
import { commitOrPlan, withWriteStage } from './transaction.mjs';

export { readRecord, recordFromText, listRecords, imageBytes } from './record-reader.mjs';
export { saveRecord } from './record-save.mjs';

// Takes an entry away with what it keeps: its file, its images (the originals and the sizes made from them), the report about it, and, where the site names a
// folder of older numbered originals (`legacyOriginals`), those and their sizes. Nothing is archived: the way back is the site's Git (SCMS: Changes, Restore).
export async function removeRecord(settings, payload, options = {}) {
  if (!isObject(payload)) throw new InputError(`Choose ${settings.singular} to remove.`);
  const slug = slugOf(payload.slug);
  return withWriteStage(settings, async stage => {
    let record;
    try { record = await readRecord(settings, slug); } catch (e) { if (e.code === 'ENOENT') throw new InputError(`This ${settings.singular} was removed already. Reload the list.`, 409); throw e; }
    if (payload.etag !== undefined && payload.etag !== record.etag) throw new InputError(`This ${settings.singular} changed after you opened it. Reload before removing it.`, 409);
    const paths = recordFiles(settings, record).map(file => file.path);
    const steps = [];
    for (const path of paths) {
      const to = await sitePath(settings.root, path);
      if (await exists(to)) steps.push({ from: null, to });
    }
    await commitOrPlan(settings, steps, stage, options);
    return { slug, removed: steps.length };
  }, options);
}
