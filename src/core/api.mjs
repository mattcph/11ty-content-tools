// What the tools do, as a list of operations that a host calls: the package's own server (which commits what they write) and SCMS (which asks for plans of the
// files, and commits them itself). Each read answers data, or `{ bytes }` for an image. Each write is told `options`, and with `options.plan` it writes nothing
// and leaves `options.plan.writes` (see planSteps in transaction.mjs).
import { imageBytes, listRecords, readRecord, removeRecord, saveRecord } from './records.mjs';
import { addManufacturer, archiveProduct, listArchives, restoreProduct } from './product-actions.mjs';
import { createSample, draftFromSample } from '../samples.mjs';
import { hash } from './files.mjs';
import { limits } from './media.mjs';
import { readRecovery } from './draft-recovery.mjs';

// `all` is the settings of every tool of the site, `active` those of the one asked for, and `query` the parameters of the read.
export const readOps = {
  meta: (all, active) => ({
    collection: active.collection, label: active.label, singular: active.singular, collections: all.map(item => ({ key: item.collection, label: item.label })), fields: active.fields,
    siteKey: hash(active.root).slice(0, 24), productActions: active.collection === 'products', timezone: active.timezone, maxImages: active.maxImages, urlPrefix: active.urlPrefix,
    previewUrl: active.previewUrl, siteName: active.siteName, imageBytes: limits.imageBytes, logo: active.logo === true, recoveryVersion: 1,
    imageTypes: active.allowSvg ? 'image/jpeg,image/png,image/webp,image/gif,image/svg+xml' : 'image/jpeg,image/png,image/webp,image/gif'
  }),
  records: (all, active) => listRecords(active),
  record: (all, active, query) => readRecord(active, query.slug),
  image: async (all, active, query) => ({ bytes: await imageBytes(active, query.slug, query.id, query.variant) }),
  archives: (all, active) => listArchives(active),
  recovery: (all, active, query) => readRecovery(active, query)
};

export const writeOps = {
  sample: (active, body, options) => createSample(active, { plan: options.plan }),
  'draft-from-sample': (active, body, options) => draftFromSample(active, body?.slug, { plan: options.plan }),
  save: (active, body, options) => saveRecord(active, body, options),
  remove: (active, body, options) => removeRecord(active, body, options),
  manufacturer: (active, body, options) => addManufacturer(active, body, options),
  archive: (active, body, options) => archiveProduct(active, body, options),
  restore: (active, body, options) => restoreProduct(active, body, options)
};
