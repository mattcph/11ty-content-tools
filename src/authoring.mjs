import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { loadConfig } from './core/config.mjs';
import { hash, InputError, isObject } from './core/files.mjs';
import { readRecord, saveRecord } from './core/records.mjs';
import { limits } from './core/media.mjs';
export { loadConfig, loadConfigs } from './core/config.mjs';
export { listRecords, readRecord, saveRecord } from './core/records.mjs';
export { addManufacturer, archiveProduct, listArchives, restoreProduct } from './core/product-actions.mjs';

const canonical = value => Array.isArray(value) ? value.map(canonical) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const fileBytes = async (path, limit) => {
  const info = await stat(path);
  if (!info.isFile() || info.size > limit) throw new InputError(`${basename(path)} is not a regular file within the size limit.`);
  return readFile(path);
};
// Agents interpret documents, then submit explicit facts and local image paths here.
// This entry point needs no HTTP server and uses exactly the form's writer.
export async function importContent({ site, input, dryRun = false } = {}) {
  if (typeof input !== 'string') throw new InputError('Provide --input <manifest.json>.');
  const file = await realpath(input), base = dirname(file);
  let manifest; try { manifest = JSON.parse((await fileBytes(file, 2 * 1024 * 1024)).toString()); } catch (error) { if (error instanceof SyntaxError) throw new InputError('The import manifest must be valid JSON.'); throw error; }
  if (!isObject(manifest) || manifest.schema !== 1 || typeof manifest.collection !== 'string' || !isObject(manifest.data)) throw new InputError('Use a schema 1 import manifest with collection and data.');
  if (!['create', 'update'].includes(manifest.operation || 'create')) throw new InputError('Choose create or update.');
  if (manifest.unresolved !== undefined && (!Array.isArray(manifest.unresolved) || manifest.unresolved.length)) throw new InputError('Resolve the reported missing facts before importing.');
  for (const key of ['id', 'images', 'heroImage', 'image', 'imageAlt', 'cardImage', 'gallery', 'updated', 'importFingerprint']) if (Object.hasOwn(manifest.data, key)) throw new InputError(`${key} is managed by the writer; use the manifest images and heroImage fields.`);
  if (manifest.body !== undefined && manifest.bodyFile !== undefined) throw new InputError('Provide body or bodyFile, not both.');
  const body = manifest.bodyFile ? (await fileBytes(resolve(base, manifest.bodyFile), 2 * 1024 * 1024)).toString() : manifest.body;
  if (typeof body !== 'string') throw new InputError('Provide a Markdown body or bodyFile.');
  const settings = await loadConfig(site || process.cwd(), manifest.collection);
  const updating = manifest.operation === 'update';
  let previous;
  if (updating) {
    if (!manifest.originalSlug || typeof manifest.etag !== 'string') throw new InputError('Updates require originalSlug and the etag returned by read.');
    previous = await readRecord(settings, manifest.originalSlug);
    if (previous.etag !== manifest.etag) throw new InputError('The record changed. Read it again before importing.', 409);
  }
  let total = 0;
  const sourceFiles = [], images = [];
  if (manifest.images !== undefined && (!Array.isArray(manifest.images) || manifest.images.length > settings.maxImages)) throw new InputError(`Choose at most ${settings.maxImages} images.`);
  for (const [index, item] of (manifest.images || []).entries()) {
    if (!isObject(item)) throw new InputError('Each image needs a path and alt text, or an existing image ID.');
    if (item.id && !item.path) {
      const image = previous?.images.find(image => image.id === item.id);
      if (!image) throw new InputError('An existing image ID was not found.');
      images.push({ ...image, ...item, source: 'existing' }); continue;
    }
    if (typeof item.path !== 'string') throw new InputError('Each new image needs a local path.');
    const path = resolve(base, item.path), bytes = await fileBytes(path, limits.imageBytes);
    total += bytes.length;
    if (total * 1.4 > limits.requestBytes) throw new InputError('The combined image import is too large.');
    if (item.key !== undefined && (typeof item.key !== 'string' || !item.key.trim())) throw new InputError('Image keys must be nonempty strings.');
    const clientId = item.key || `image-${index + 1}`;
    if (images.some(image => image.clientId === clientId)) throw new InputError('Image keys must be distinct.');
    images.push({ source: 'new', clientId, name: basename(path), data: bytes.toString('base64'), alt: item.alt, caption: item.caption, credit: item.credit });
    sourceFiles.push({ name: basename(path), hash: hash(bytes) });
  }
  if (manifest.sources !== undefined && !Array.isArray(manifest.sources)) throw new InputError('sources must be an array of local document paths.');
  for (const source of manifest.sources || []) {
    if (typeof source !== 'string') throw new InputError('sources must contain local document paths.');
    const bytes = await fileBytes(resolve(base, source), 32 * 1024 * 1024);
    sourceFiles.push({ name: basename(source), hash: hash(bytes) });
  }
  const fingerprint = hash(JSON.stringify(canonical({ ...manifest, body, bodyFile: undefined, sourceFiles })));
  if (!updating) {
    try {
      const found = await readRecord(settings, manifest.data.slug);
      if (found.data.importFingerprint === fingerprint) return { alreadyImported: true, collection: settings.collection, slug: found.slug, url: found.data.permalink || `${settings.urlPrefix}${found.slug}/`, etag: found.etag };
      throw new InputError('This slug is already in use. Read it and use an explicit update.', 409);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const payload = {
    originalSlug: previous?.slug, etag: manifest.etag,
    data: { ...(previous?.data || {}), ...manifest.data, importFingerprint: fingerprint }, body,
    images: manifest.images === undefined ? previous?.images || [] : images,
    heroImage: manifest.heroImage ?? previous?.data.heroImage ?? '', timeChoices: manifest.timeChoices || {}
  };
  const result = await saveRecord(settings, payload, { dryRun, sourceReport: { importedAt: new Date().toISOString(), fingerprint, files: sourceFiles } });
  return { valid: true, dryRun, collection: settings.collection, slug: result.slug, url: result.url, etag: result.etag, draft: result.data.draft, images: result.data.images?.length || 0 };
}

export { createSample, draftFromSample } from './samples.mjs';
