import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { copySiteTree, exists, hash, InputError, isObject, parseMarkdown, sitePath, slugOf } from './files.mjs';
import { commitOrPlan, withWriteStage } from './transaction.mjs';
import { readRecord } from './record-reader.mjs';
import { legacyAssets, recordAssets, recordFiles, recordPath, recordUrl } from './record-paths.mjs';
import { productLookups } from './product-registries.mjs';

async function transaction(settings, work, options = {}) {
  if (settings.collection !== 'products') throw new InputError('Choose Products for this operation.');
  return withWriteStage(settings, work, options);
}
export async function addManufacturer(settings, payload, options = {}) {
  return transaction(settings, async stage => {
    if (!isObject(payload) || typeof payload.name !== 'string' || !payload.name.trim()) throw new InputError('Manufacturer name is required.');
    const key = slugOf(payload.key), { manufacturers } = await productLookups(settings);
    if (Object.hasOwn(manufacturers, key)) throw new InputError('This manufacturer key is already registered.', 409);
    const updated = { ...manufacturers, [key]: { name: payload.name.trim() } };
    const source = join(stage, 'manufacturers.json');
    await writeFile(source, JSON.stringify(Object.fromEntries(Object.entries(updated).sort(([a], [b]) => a.localeCompare(b))), null, 2) + '\n');
    await commitOrPlan(settings, [{ from: source, to: await sitePath(settings.root, settings.manufacturers) }], stage, options);
    return { key, name: payload.name.trim() };
  }, options);
}
export async function archiveProduct(settings, payload, options = {}) {
  return transaction(settings, async stage => {
    if (!isObject(payload)) throw new InputError('Choose a product to archive.');
    const slug = slugOf(payload.slug), record = await readRecord(settings, slug);
    if (payload.etag !== record.etag) throw new InputError('This product changed after you opened it. Reload before archiving.', 409);
    const destination = `${settings.archive}/${randomUUID()}`, bundle = join(stage, 'archive');
    await mkdir(bundle);
    const { steps, savedPaths } = await stageArchive(settings, record, bundle);
    if (hash(await readFile(await sitePath(settings.root, recordPath(settings, slug)))) !== record.etag) throw new InputError('The product changed during archiving. Reload before archiving.', 409);
    await writeFile(join(bundle, 'manifest.json'), JSON.stringify({ schema: 1, slug, title: record.data.title, archivedAt: new Date().toISOString(), paths: savedPaths }));
    await commitOrPlan(settings, [{ from: bundle, to: await sitePath(settings.root, destination) }, ...steps], stage, options);
    return { archivedTo: destination };
  }, options);
}

async function stageArchive(settings, record, bundle) {
  const steps = [], savedPaths = [];
  for (const { path, name } of recordFiles(settings, record)) {
    const from = await sitePath(settings.root, path);
    if (!await exists(from)) continue;
    await copySiteTree(settings.root, from, join(bundle, name));
    steps.push({ from: null, to: from });
    savedPaths.push({ path, name });
  }
  return { steps, savedPaths };
}

const archiveKey = value => {
  if (typeof value !== 'string' || !/^[a-f0-9-]{36}$/.test(value)) throw new InputError('Choose an archived product.');
  return value;
};
export async function listArchives(settings) {
  if (settings.collection !== 'products') throw new InputError('Choose Products for this operation.');
  const folder = await sitePath(settings.root, settings.archive);
  if (!await exists(folder)) return [];
  const results = [];
  for (const name of await readdir(folder)) {
    if (!/^[a-f0-9-]{36}$/.test(name)) continue;
    const manifest = await sitePath(settings.root, `${settings.archive}/${name}/manifest.json`);
    if (!await exists(manifest)) continue;
    const data = JSON.parse(await readFile(manifest, 'utf8'));
    results.push({ archiveId: name, slug: data.slug, title: data.title, archivedAt: data.archivedAt });
  }
  return results.sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}
export async function restoreProduct(settings, payload, options = {}) {
  return transaction(settings, async stage => {
    const key = archiveKey(payload?.archiveId), prefix = `${settings.archive}/${key}`;
    const { slug, data, paths, allowed } = await readArchive(settings, prefix);
    const steps = await stageRestoration(settings, prefix, paths, allowed, stage);
    steps.push({ from: null, to: await sitePath(settings.root, prefix) });
    await commitOrPlan(settings, steps, stage, options);
    return { slug, url: recordUrl(settings, slug, data.permalink) };
  }, options);
}

async function readArchive(settings, prefix) {
  const manifest = JSON.parse(await readFile(await sitePath(settings.root, `${prefix}/manifest.json`), 'utf8'));
  const slug = slugOf(manifest.slug);
  if (manifest.schema !== 1 || !Array.isArray(manifest.paths)) throw new InputError('This archive needs manual restoration.');
  const markdownPath = recordPath(settings, slug);
  const record = manifest.paths.find(entry => entry.path === markdownPath);
  if (!record || record.name !== `${slug}.md`) throw new InputError('This archive has an invalid record path.');
  const { data } = parseMarkdown(await readFile(await sitePath(settings.root, `${prefix}/${record.name}`), 'utf8'));
  // Keep the legacy allowlist's empty-ID behavior as well as current managed assets.
  const files = [{ path: markdownPath, name: `${slug}.md` }, ...recordAssets(settings, data.id || ''), ...legacyAssets(settings, slug)];
  return { slug, data, paths: manifest.paths, allowed: new Map(files.map(file => [file.path, file.name])) };
}

async function stageRestoration(settings, prefix, paths, allowed, stage) {
  const steps = [], seen = new Set();
  for (const entry of paths) {
    if (allowed.get(entry.path) !== entry.name || seen.has(entry.path)) throw new InputError('This archive has an unexpected path.');
    seen.add(entry.path);
    const to = await sitePath(settings.root, entry.path);
    if (await exists(to)) throw new InputError('Restoring would overwrite existing files. Resolve the conflict first.', 409);
    const from = join(stage, entry.name);
    await copySiteTree(settings.root, await sitePath(settings.root, `${prefix}/${entry.name}`), from);
    steps.push({ from, to });
  }
  return steps;
}
