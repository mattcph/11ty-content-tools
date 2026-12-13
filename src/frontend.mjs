import { readdir, copyFile, mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './core/config.mjs';
import { exists, InputError, sitePath } from './core/files.mjs';
import { listedPages } from './core/list-pages.mjs';

const folder = fileURLToPath(new URL('../frontend/', import.meta.url));

// The site's own page layout, as a path inside its includes folder: the first of the usual names that prints the page's content.
// The tools' pages are drawn inside it, so a site gets its header, footer and styles on them without copying a template.
export async function findPageLayout(site, source = 'src') {
  for (const name of ['layouts/base.njk', 'layouts/default.njk', 'layouts/site.njk', 'layouts/main.njk', 'base.njk', 'default.njk']) {
    const path = `${source}/_includes/${name}`;
    try {
      const file = await sitePath(site, path);
      if (await exists(file) && /\{\{\s*content\b/.test(await readFile(file, 'utf8'))) return name;
    } catch { /* not readable: not a layout */ }
  }
  return '';
}
const pageTemplate = layout => `---\nlayout: ${layout}\n---\n<link rel="stylesheet" href="/assets/content-tools/content.css">\n<div class="ct-root">{{ content | safe }}</div>\n<script src="/assets/content-tools/product-zoom.js" defer></script>\n`;

// The package's own files. A site is served these as they are, and may copy any of them ("eject") to change it. An id is `templates/<name>` or `assets/<name>`.
const targets = { templates: '_includes/content-tools', assets: 'assets/content-tools' };
const PAGE = 'templates/page.njk'; // written for the site (it holds the site's layout), so it is never updated
export async function packageFiles() {
  const files = [];
  for (const kind of Object.keys(targets)) for (const name of (await readdir(join(folder, kind))).sort()) if (!name.startsWith('.')) files.push({ id: `${kind}/${name}`, kind, name, from: join(folder, kind, name) });
  return files;
}
const hashOf = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const manifestPath = source => `${source}/_includes/content-tools/.package-copies.json`;
async function readManifest(root, source) {
  const file = await sitePath(root, manifestPath(source));
  try { return JSON.parse(await readFile(file, 'utf8')).files ?? {}; } catch { return {}; }
}
async function writeManifest(root, source, files) {
  const file = await sitePath(root, manifestPath(source));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ note: 'Which version of the package each copied file was taken from. Read by: content-tools update. Safe to delete; the files are then treated as changed by you.', files }, null, 2)}\n`);
}

// What a name given to `eject` stands for. A tool name is the files that draw that tool; a file name needs no extension for a template.
const groups = {
  events: ['event', 'events-listing'], news: ['news'], blog: ['blog'], members: ['member', 'member-card', 'members-listing'],
  products: ['products', 'product-card', 'product-listing', 'products.js'], cards: ['card', 'metadata', 'topics', 'pagination'],
  parts: ['hero', 'gallery', 'caption', 'back', 'heading'], css: ['content.css'], scripts: ['product-zoom.js', 'search-core.js', 'products.js'], page: ['page', 'base']
};
export function resolveNames(names, files) {
  const ids = new Set();
  for (const name of names) {
    const wanted = groups[name] ?? [name];
    for (const part of wanted) {
      const found = files.filter(file => file.name === part || file.name === `${part}.njk` || file.id === part);
      if (!found.length) throw new InputError(`${name} is not a file or a tool of the package. Choose from: ${Object.keys(groups).join(', ')}, or a file name such as card or content.css.`);
      for (const file of found) ids.add(file.id);
    }
  }
  return [...ids];
}

// Copies files into the site so the site can change them. A file the site already has is kept, never replaced. The version copied is recorded so `update` can tell
// a copy that was not changed from one that was.
export async function installFrontend(site, { dryRun = false, pageLayout = '', only } = {}) {
  const settings = await loadConfig(site), root = settings.root, source = settings.source;
  const created = [], kept = [], recorded = await readManifest(root, source);
  let tracked = false;
  for (const file of await packageFiles()) {
    if (only && !only.includes(file.id)) continue;
    const path = `${source}/${targets[file.kind]}/${file.name}`, to = await sitePath(root, path);
    if (await exists(to)) { kept.push(path); continue; }
    if (!dryRun) {
      await mkdir(dirname(to), { recursive: true });
      if (file.id === PAGE) await writeFile(to, pageTemplate(pageLayout || 'content-tools/base.njk'));
      else { await copyFile(file.from, to); recorded[file.id] = await hashOf(file.from); tracked = true; }
    }
    created.push(path);
  }
  if (tracked) await writeManifest(root, source, recorded);
  return { created, kept };
}
export async function ejectFrontend(site, names = [], { dryRun = false, all = false } = {}) {
  const files = await packageFiles();
  if (!all && !names.length) throw new InputError(`Say what to copy: a tool (${Object.keys(groups).filter(key => !['cards', 'parts', 'css', 'scripts', 'page'].includes(key)).join(', ')}), cards, css or a file name, or --all.`);
  return installFrontend(site, { dryRun, only: all ? files.map(file => file.id) : resolveNames(names, files) });
}

// Compares the site's copies with the package. Only files the site has copied are looked at: the others are served by the package and are always current.
//   current   the copy is the package's file.        available / updated   the copy was not changed and the package has a newer file.
//   yours     the copy was changed, the package's file was not.        conflicts   both changed (or the copy's origin is unknown): nothing is touched.
// apply writes the unchanged copies' new versions. force also replaces a changed copy, after saving it as <file>.orig; writeNew saves the package's file beside it as <file>.package.
export async function updateFrontend(site, { apply = false, force = false, writeNew = false } = {}) {
  const settings = await loadConfig(site), root = settings.root, source = settings.source;
  const recorded = await readManifest(root, source), result = { apply, current: [], available: [], updated: [], yours: [], conflicts: [], written: [] };
  let changed = false;
  for (const file of await packageFiles()) {
    if (file.id === PAGE) continue;
    const path = `${source}/${targets[file.kind]}/${file.name}`, to = await sitePath(root, path);
    if (!await exists(to)) continue;
    const [mine, theirs] = [await hashOf(to), await hashOf(file.from)], was = recorded[file.id];
    if (mine === theirs) { result.current.push(path); if (apply && was !== theirs) { recorded[file.id] = theirs; changed = true; } continue; }
    if (was && was === theirs) { result.yours.push(path); continue; }
    const overwrite = async () => { await copyFile(file.from, to); recorded[file.id] = theirs; changed = true; };
    if (was && mine === was) {
      if (!apply) { result.available.push(path); continue; }
      await overwrite(); result.updated.push(path); continue;
    }
    result.conflicts.push({ path, reason: was ? 'you changed it and the package did too' : 'no record of the version it was copied from' });
    if (apply && writeNew) { await copyFile(file.from, `${to}.package`); result.written.push(`${path}.package`); }
    if (apply && force) { await rename(to, `${to}.orig`); await overwrite(); result.updated.push(path); result.written.push(`${path}.orig`); }
  }
  if (apply && changed) await writeManifest(root, source, recorded);
  return result;
}

// The package's templates and styles are served to the build as if they were in the site, unless the site has a file of its own at the same place.
// Layouts are added as virtual templates; the files they include are found by a loader that is asked after the site's own includes folder.
const served = new WeakSet();
function servePackage(config, first) {
  if (!first?.root || served.has(config)) return;
  served.add(config);
  const includes = join(first.root, first.source, targets.templates), assets = join(first.root, first.source, targets.assets);
  const templates = join(folder, 'templates'), own = name => existsSync(join(includes, name));
  for (const name of readdirSync(templates)) if (!own(name)) config.addTemplate(`_includes/content-tools/${name}`, readFileSync(join(templates, name), 'utf8'));
  for (const name of readdirSync(join(folder, 'assets'))) if (!existsSync(join(assets, name))) config.addPassthroughCopy({ [join(folder, 'assets', name)]: `assets/content-tools/${name}` });
  config.amendLibrary('njk', env => env.loaders.push({
    async: false, cache: {}, isRelative: () => false, resolve: (_from, name) => name,
    getSource(name) {
      const match = /^content-tools\/([\w.-]+)$/.exec(name), file = match && join(templates, match[1]);
      return file && existsSync(file) ? { src: readFileSync(file, 'utf8'), path: file, noCache: false } : null;
    }
  }));
}

export function productCatalog(items, lookups) {
  return items.map(({ data: p, url }) => {
    const hero = p.images?.find(image => image.id === p.heroImage);
    return { id: p.id, name: p.title, manufacturer: p.manufacturer, manufacturerName: lookups.manufacturers[p.manufacturer]?.name || p.manufacturer,
      type: p.productType, typeName: lookups.productTypes[p.productType] || p.productType, status: p.status, statusLabel: lookups.statuses[p.status] || p.status,
      description: p.shortDescription, url, cardImage: p.cardImage || hero?.card || p.image, cardImageAlt: p.imageAlt || hero?.alt || '' };
  });
}
// Listing pages are excluded from collections.all. Check the same page markers
// used by the installer and Sitemap, including pages a site supplies itself.
function hasEventPage({ root, source, landingUrl, urlPrefix }, view) {
  const url = (landingUrl || urlPrefix) + (view === 'archive' ? 'archive/' : '');
  let names;
  try { names = readdirSync(join(root, source), { recursive: true }); } catch { return false; }
  for (const name of names.filter(item => /\.(njk|md|html)$/.test(item) && !item.split('/').includes('node_modules')).slice(0, 5000)) {
    try {
      const text = readFileSync(join(root, source, name), 'utf8');
      if (/^eventsView:\s*['"]?(\w+)['"]?\s*$/m.exec(text)?.[1] === view ||
        /^permalink:\s*['"]?([^'"\s]+)['"]?\s*$/m.exec(text)?.[1] === url) return true;
    } catch { /* unreadable: not a page */ }
  }
  return false;
}

export function frontendPlugin(config, { settings } = {}) {
  const types = Array.isArray(settings) ? settings : [settings], products = types.find(type => type.collection === 'products');
  servePackage(config, types[0]);
  // The archive of past events is a page of the package, at the Events page's address and archive/. A site that wrote its own archive page keeps it.
  const events = types.find(type => type.collection === 'events');
  const ownArchive = events ? hasEventPage(events, 'archive') : true;
  // A page the build makes with no file of the site's is listed for the sitemap here; the sitemap can not find it in the site's files or its collections.
  if (!ownArchive) listedPages(config).push(() => `${events.landingUrl || events.urlPrefix}archive/`);
  if (!ownArchive) config.addTemplate('content-tools/events-archive.njk', ' ', {
    layout: 'content-tools/events-listing.njk', title: `${events.label} archive`, description: `Past ${events.label.toLowerCase()}.`, eventsView: 'archive', contentType: 'listing', eleventyExcludeFromCollections: true,
    eleventyImport: { collections: ['events'] },
    eleventyComputed: {
      permalink: () => `${events.landingUrl || events.urlPrefix}archive/`,
      // SCMS installs with --no-landing. The Events page can be added later.
      hideUpcomingLink: () => !hasEventPage(events, 'upcoming')
    }
  });
  if (products) config.addTemplate('content-tools/catalog.11ty.js', ({ collections }) => JSON.stringify(productCatalog(collections.products || [], products.lookups)), {
    permalink: `${products.urlPrefix}catalog.json`, layout: false, eleventyExcludeFromCollections: true, eleventyImport: { collections: ['products'] }
  });
}
