// Private, local recovery copies. These are never entry writes or public assets.
// Each form owns one copy; another open form's unsaved work is never overwritten.
import { mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, relative, sep } from 'node:path';
import { hash, InputError, isObject, sitePath, slugOf } from './files.mjs';
import { limits } from './media.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;
const metadataLimit = limits.requestBytes;

async function location(settings, entry) {
  if (entry !== '@new') slugOf(entry);
  slugOf(settings.collection);
  const folder = `.content-tools/drafts/v1/${settings.collection}/${hash(entry)}`;
  // A custom public source must not expose the private store.
  const source = await sitePath(settings.root, settings.source || 'src');
  const path = await sitePath(settings.root, folder);
  const tail = relative(source, path);
  if (!tail || (tail !== '..' && !tail.startsWith('..' + sep))) throw new InputError('Draft recovery must stay outside the public source folder.', 409);
  return folder;
}

async function privateWrite(root, path, bytes) {
  const file = await sitePath(root, path);
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  // Recheck after creating parents, and never follow a linked final component.
  await sitePath(root, path);
  const temporary = `${path}.${randomUUID()}.tmp`;
  const tempFile = await sitePath(root, temporary);
  const handle = await open(tempFile, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    await sitePath(root, path);
    await rename(tempFile, file);
  } finally {
    await handle.close().catch(() => {});
    await rm(tempFile, { force: true });
  }
}

async function boundedRead(root, path, limit) {
  const file = await sitePath(root, path), info = await stat(file);
  if (!info.isFile() || info.size > limit) throw new InputError('The recovery copy is too large or is not a regular file.', 413);
  return readFile(file);
}

export async function readRecovery(settings, query) {
  if (query.siteKey !== undefined && query.siteKey !== hash(settings.root).slice(0, 24)) throw new InputError('The open site changed. Its recovery copy was left alone.', 409);
  const folder = await location(settings, query.entry);
  if (query.asset !== undefined) {
    if (!digest.test(query.asset)) throw new InputError('Invalid recovery asset.');
    return { data: (await boundedRead(settings.root, `${folder}/assets/${query.asset}`, limits.imageBytes)).toString('base64') };
  }
  let names;
  try { names = await readdir(await sitePath(settings.root, folder)); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const copies = [];
  for (const name of names.filter(name => uuid.test(name.replace(/\.json$/, '')) && name.endsWith('.json'))) {
    const copy = JSON.parse((await boundedRead(settings.root, `${folder}/${name}`, metadataLimit)).toString());
    if (copy.schema !== 1 || copy.entry !== query.entry || !uuid.test(copy.writer) || !isObject(copy.snapshot)) throw new InputError('An unknown recovery copy was preserved. Update Content Tools before restoring it.', 409);
    copies.push(copy);
  }
  copies.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.writer.localeCompare(b.writer));
  return copies[0] || null;
}

export async function writeRecovery(settings, body) {
  if (!isObject(body) || !uuid.test(body.writer)) throw new InputError('Invalid recovery owner.');
  if (body.siteKey !== undefined && body.siteKey !== hash(settings.root).slice(0, 24)) throw new InputError('The open site changed. Its recovery copy was left alone.', 409);
  const folder = await location(settings, body.entry);
  if (body.action === 'asset') {
    if (typeof body.data !== 'string' || body.data.length > Math.ceil(limits.imageBytes / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.data)) throw new InputError('The recovery image is too large or invalid.', 413);
    const bytes = Buffer.from(body.data, 'base64');
    if (bytes.length > limits.imageBytes || bytes.toString('base64') !== body.data) throw new InputError('The recovery image is too large or invalid.', 413);
    const asset = hash(bytes);
    await privateWrite(settings.root, `${folder}/assets/${asset}`, bytes);
    return { asset };
  }
  if (body.action === 'discard') {
    const writers = new Set([body.writer, ...(body.restored ? [body.restored] : [])]);
    for (const writer of writers) {
      if (!uuid.test(writer)) throw new InputError('Invalid recovery owner.');
    }
    for (const writer of writers) await rm(await sitePath(settings.root, `${folder}/${writer}.json`), { force: true });
    // Assets may still belong to another form or a save in progress. Keep them.
    return { ok: true };
  }
  if (body.action !== 'save' || !isObject(body.snapshot)) throw new InputError('Invalid recovery action.');
  if ((body.snapshot.record?.slug || '@new') !== body.entry) throw new InputError('This recovery copy belongs to a different entry.', 409);
  if (!Array.isArray(body.snapshot.images) || body.snapshot.images.length > settings.maxImages) throw new InputError('Invalid recovery gallery.');
  for (const image of body.snapshot.images) {
    if (image.data !== undefined) throw new InputError('Send recovery images separately.');
    if (image.recoveryAsset !== undefined) {
      if (!digest.test(image.recoveryAsset)) throw new InputError('Invalid recovery asset.');
      await boundedRead(settings.root, `${folder}/assets/${image.recoveryAsset}`, limits.imageBytes);
    }
  }
  const copy = { schema: 1, entry: body.entry, writer: body.writer, updatedAt: new Date().toISOString(), snapshot: body.snapshot };
  const text = JSON.stringify(copy);
  if (Buffer.byteLength(text) > metadataLimit) throw new InputError('The recovery text is too large. Your previous recovery copy was kept.', 413);
  await privateWrite(settings.root, `${folder}/${body.writer}.json`, text);
  return { ok: true };
}
