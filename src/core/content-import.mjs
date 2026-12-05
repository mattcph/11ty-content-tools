import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { loadConfig } from './config.mjs';
import { hash, InputError, isObject } from './files.mjs';
import { readRecord } from './record-reader.mjs';
import { saveRecord } from './record-save.mjs';
import { recordUrl } from './record-paths.mjs';
import { limits } from './media.mjs';

const canonical = value => Array.isArray(value) ? value.map(canonical) : isObject(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;

async function fileBytes(path, limit) {
  const info = await stat(path);
  if (!info.isFile() || info.size > limit) throw new InputError(`${basename(path)} is not a regular file within the size limit.`);
  return readFile(path);
}

async function readManifest(input) {
  if (typeof input !== 'string') throw new InputError('Provide --input <manifest.json>.');
  const file = await realpath(input), base = dirname(file);
  let manifest;
  try { manifest = JSON.parse((await fileBytes(file, 2 * 1024 * 1024)).toString()); }
  catch (error) {
    if (error instanceof SyntaxError) throw new InputError('The import manifest must be valid JSON.');
    throw error;
  }
  return { manifest, base };
}

function validateManifest(manifest) {
  if (!isObject(manifest) || manifest.schema !== 1 || typeof manifest.collection !== 'string' || !isObject(manifest.data)) throw new InputError('Use a schema 1 import manifest with collection and data.');
  if (!['create', 'update'].includes(manifest.operation || 'create')) throw new InputError('Choose create or update.');
  if (manifest.unresolved !== undefined && (!Array.isArray(manifest.unresolved) || manifest.unresolved.length)) throw new InputError('Resolve the reported missing facts before importing.');
  for (const key of ['id', 'images', 'heroImage', 'image', 'imageAlt', 'cardImage', 'gallery', 'updated', 'importFingerprint']) {
    if (Object.hasOwn(manifest.data, key)) throw new InputError(`${key} is managed by the writer; use the manifest images and heroImage fields.`);
  }
  if (manifest.body !== undefined && manifest.bodyFile !== undefined) throw new InputError('Provide body or bodyFile, not both.');
}

async function readBody(manifest, base) {
  const body = manifest.bodyFile ? (await fileBytes(resolve(base, manifest.bodyFile), 2 * 1024 * 1024)).toString() : manifest.body;
  if (typeof body !== 'string') throw new InputError('Provide a Markdown body or bodyFile.');
  return body;
}

async function previousImport(settings, manifest) {
  if (!manifest.originalSlug || typeof manifest.etag !== 'string') throw new InputError('Updates require originalSlug and the etag returned by read.');
  const previous = await readRecord(settings, manifest.originalSlug);
  if (previous.etag !== manifest.etag) throw new InputError('The record changed. Read it again before importing.', 409);
  return previous;
}

async function readImportImages(settings, manifest, previous, base) {
  let total = 0;
  const sourceFiles = [], images = [];
  if (manifest.images !== undefined && (!Array.isArray(manifest.images) || manifest.images.length > settings.maxImages)) throw new InputError(`Choose at most ${settings.maxImages} images.`);
  for (const [index, item] of (manifest.images || []).entries()) {
    if (!isObject(item)) throw new InputError('Each image needs a path and alt text, or an existing image ID.');
    if (item.id && !item.path) {
      const image = previous?.images.find(image => image.id === item.id);
      if (!image) throw new InputError('An existing image ID was not found.');
      images.push({ ...image, ...item, source: 'existing' });
      continue;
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
  return { images, sourceFiles };
}

async function readSourceFiles(sources, base) {
  if (sources !== undefined && !Array.isArray(sources)) throw new InputError('sources must be an array of local document paths.');
  const files = [];
  for (const source of sources || []) {
    if (typeof source !== 'string') throw new InputError('sources must contain local document paths.');
    const bytes = await fileBytes(resolve(base, source), 32 * 1024 * 1024);
    files.push({ name: basename(source), hash: hash(bytes) });
  }
  return files;
}

async function existingImport(settings, manifest, fingerprint) {
  try {
    const found = await readRecord(settings, manifest.data.slug);
    if (found.data.importFingerprint === fingerprint) {
      return { alreadyImported: true, collection: settings.collection, slug: found.slug, url: recordUrl(settings, found.slug, found.data.permalink), etag: found.etag };
    }
    throw new InputError('This slug is already in use. Read it and use an explicit update.', 409);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function importPayload(manifest, previous, body, images, fingerprint) {
  return {
    originalSlug: previous?.slug, etag: manifest.etag,
    data: { ...(previous?.data || {}), ...manifest.data, importFingerprint: fingerprint }, body,
    images: manifest.images === undefined ? previous?.images || [] : images,
    heroImage: manifest.heroImage ?? previous?.data.heroImage ?? '', timeChoices: manifest.timeChoices || {}
  };
}

// Import facts and explicit local paths through the form's writer, without a second committer or server.
export async function importContent({ site, input, dryRun = false } = {}) {
  const { manifest, base } = await readManifest(input);
  validateManifest(manifest);
  const body = await readBody(manifest, base);
  const settings = await loadConfig(site || process.cwd(), manifest.collection);
  const updating = manifest.operation === 'update';
  const previous = updating ? await previousImport(settings, manifest) : undefined;
  const { images, sourceFiles: imageSources } = await readImportImages(settings, manifest, previous, base);
  const sourceFiles = imageSources.concat(await readSourceFiles(manifest.sources, base));
  const fingerprint = hash(JSON.stringify(canonical({ ...manifest, body, bodyFile: undefined, sourceFiles })));
  if (!updating) {
    const existing = await existingImport(settings, manifest, fingerprint);
    if (existing) return existing;
  }
  const payload = importPayload(manifest, previous, body, images, fingerprint);
  const result = await saveRecord(settings, payload, { dryRun, sourceReport: { importedAt: new Date().toISOString(), fingerprint, files: sourceFiles } });
  return { valid: true, dryRun, collection: settings.collection, slug: result.slug, url: result.url, etag: result.etag, draft: result.data.draft, images: result.data.images?.length || 0 };
}
