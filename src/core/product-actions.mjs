import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { exists, hash, InputError, isObject, parseMarkdown, sitePath, slugOf } from './files.mjs';
import { commitOrPlan, lockFor } from './transaction.mjs';
import { readRecord } from './records.mjs';
import { productLookups } from './product-registries.mjs';

async function transaction(settings, work, options = {}) {
  if (settings.collection !== 'products') throw new InputError('Choose Products for this operation.');
  const release = await lockFor(settings, options), stage = await sitePath(settings.root, `.content-tools/staging/${randomUUID()}`);
  let preserve = false;
  try { await mkdir(stage, { recursive: true }); return await work(stage); }
  catch (error) { preserve = Boolean(error.keepRecovery); throw error; }
  finally { if (!preserve) await rm(stage, { recursive: true, force: true }); await release(preserve); }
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
    const paths = [[`${settings.source}/${settings.folder}/${slug}.md`, `${slug}.md`]];
    if (record.data.id) {
      const storage = hash(record.data.id).slice(0, 24);
      paths.push([`${settings.originals}/${storage}`, 'originals'], [`${settings.source}/${settings.media}/${storage}`, 'media'], [`${settings.sources}/${storage}.json`, 'sources.json']);
    }
    if (settings.legacyOriginals) paths.push([`${settings.legacyOriginals}/${slug}`, 'legacy-originals'], [`${settings.source}/${settings.media}/${slug}`, 'legacy-media']);
    const steps = [], savedPaths = [];
    for (const [path, name] of paths) {
      const from = await sitePath(settings.root, path);
      if (!await exists(from)) continue;
      // Resolve every child first so recursive copying cannot follow a link outside the site.
      await cp(from, join(bundle, name), { recursive: true, filter: async source => { await sitePath(settings.root, source.slice(settings.root.length + 1)); return true; } });
      steps.push({ from: null, to: from });
      savedPaths.push({ path, name });
    }
    if (hash(await readFile(await sitePath(settings.root, `${settings.source}/${settings.folder}/${slug}.md`))) !== record.etag) throw new InputError('The product changed during archiving. Reload before archiving.', 409);
    await writeFile(join(bundle, 'manifest.json'), JSON.stringify({ schema: 1, slug, title: record.data.title, archivedAt: new Date().toISOString(), paths: savedPaths }));
    await commitOrPlan(settings, [{ from: bundle, to: await sitePath(settings.root, destination) }, ...steps], stage, options);
    return { archivedTo: destination };
  }, options);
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
    const manifest = JSON.parse(await readFile(await sitePath(settings.root, `${prefix}/manifest.json`), 'utf8'));
    const slug = slugOf(manifest.slug);
    if (manifest.schema !== 1 || !Array.isArray(manifest.paths)) throw new InputError('This archive needs manual restoration.');
    const markdownPath = `${settings.source}/${settings.folder}/${slug}.md`;
    const record = manifest.paths.find(entry => entry.path === markdownPath);
    if (!record || record.name !== `${slug}.md`) throw new InputError('This archive has an invalid record path.');
    const parsed = parseMarkdown(await readFile(await sitePath(settings.root, `${prefix}/${record.name}`), 'utf8'));
    const storage = hash(parsed.data.id || '').slice(0, 24);
    const allowed = new Map([[markdownPath, `${slug}.md`], [`${settings.originals}/${storage}`, 'originals'], [`${settings.source}/${settings.media}/${storage}`, 'media'], [`${settings.sources}/${storage}.json`, 'sources.json']]);
    if (settings.legacyOriginals) { allowed.set(`${settings.legacyOriginals}/${slug}`, 'legacy-originals'); allowed.set(`${settings.source}/${settings.media}/${slug}`, 'legacy-media'); }
    const steps = [], seen = new Set();
    for (const entry of manifest.paths) {
      if (allowed.get(entry.path) !== entry.name || seen.has(entry.path)) throw new InputError('This archive has an unexpected path.');
      seen.add(entry.path);
      const to = await sitePath(settings.root, entry.path);
      if (await exists(to)) throw new InputError('Restoring would overwrite existing files. Resolve the conflict first.', 409);
      const from = join(stage, entry.name);
      await cp(await sitePath(settings.root, `${prefix}/${entry.name}`), from, { recursive: true, filter: async source => { await sitePath(settings.root, source.slice(settings.root.length + 1)); return true; } });
      steps.push({ from, to });
    }
    steps.push({ from: null, to: await sitePath(settings.root, prefix) });
    await commitOrPlan(settings, steps, stage, options);
    return { slug, url: parsed.data.permalink || `${settings.urlPrefix}${slug}/` };
  }, options);
}
