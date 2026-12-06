// How SCMS uses Content Tools. SCMS's editor loads this file from the site's installed package, asks it what the tools are, reads through it, and asks it for
// plans: a save, an archive or a restore answers what to tell the form and the files it would write, and SCMS commits the files itself (with its journal, its
// check against the draft and its undo). Nothing here writes to the site or starts a server. The package's own server (`content-tools serve`) is for sites
// that do not use SCMS.
import { loadConfigs } from './core/config.mjs';
import { readOps, writeOps } from './core/api.mjs';
import { refreshSettings } from './core/registries.mjs';
import { InputError } from './core/files.mjs';
import { entriesAt, isSetUp, listEntries, moveEntries } from './core/entries.mjs';
import { presetFor, toolCatalog } from './presets.mjs';
import { writeRecovery } from './core/draft-recovery.mjs';

// Changed only when what `describe`, `read` or `plan` answer changes in a way that an older SCMS would not understand.
export const apiVersion = 1;

// What the site has: its tools and how each is called, for SCMS's own words (a tool's name, one of its entries, the button that adds one).
export async function describe(root) {
  const all = await loadConfigs(root);
  const [first] = all;
  return {
    apiVersion, siteName: first?.siteName ?? '', previewUrl: first?.previewUrl ?? '',
    tools: all.map(item => ({ key: item.collection, label: item.label, singular: item.singular, newLabel: `New ${item.singular}`, urlPrefix: item.urlPrefix, maxImages: item.maxImages })),
    catalog: toolCatalog(all)
  };
}

async function scope(root, collection) {
  const all = await loadConfigs(root);
  const key = presetFor(collection || all[0]?.collection).key;
  const found = all.find(item => item.collection === key);
  if (!found) throw new InputError('Choose a tool this site has.');
  return { all, active: await refreshSettings(found) };
}

// `request` is { op, collection, ...the parameters of the read }. Answers data, or `{ bytes }` for an image.
export async function read(root, request) {
  if (!Object.hasOwn(readOps, request?.op)) throw new InputError('Not found.', 404);
  const { all, active } = await scope(root, request.collection);
  return readOps[request.op](all, active, request);
}

// `request` is { op, collection, body }. Answers { result, writes }: `result` is what the form is told, and `writes` the files as they would be after the change,
// { path, before, after } with paths from the site's folder, text as strings and other files as bytes, and `after` null for a file that goes.
export async function plan(root, request) {
  if (!Object.hasOwn(writeOps, request?.op)) throw new InputError('Not found.', 404);
  const { active } = await scope(root, request.collection);
  const planned = {};
  const result = await writeOps[request.op](active, request.body, { plan: planned });
  return { result, writes: planned.writes ?? [] };
}

// Optional v1 capability: private unsaved forms, independent of content plans,
// draft builds and undo. Only this fixed private store is writable here.
export async function recovery(root, request) {
  const { active } = await scope(root, request.collection);
  return writeRecovery(active, request.body);
}

// The entries of every tool the site has set up (its data file is there), whether or not a page lists them, for a list of them all:
// { tools: [{ tool, label, entriesAt, total, capped, entries: [{ key, tool, slug, title, status, date, url, path }] }] }. `status` is draft, sample or published.
export async function entries(root, { limit = 1000 } = {}) {
  const tools = [];
  for (const settings of await loadConfigs(root)) {
    if (!await isSetUp(settings)) continue;
    const found = await listEntries(await refreshSettings(settings), { limit });
    tools.push({ tool: settings.collection, label: settings.label, entriesAt: await entriesAt(settings), total: found.total, capped: found.total > found.entries.length, entries: found.entries });
  }
  return { tools };
}

// What it takes to put a tool's entries under the address of the page that lists them (`from` is the page's address before, when it moves): the data file's
// `urlPrefix` and the settings' `urlPrefix` must say the same. Answers { ok, writes, summary } or { ok: false, error }, writes as `plan` does (text files).
export async function moveToolEntries(root, tool, to, from) {
  const { active } = await scope(root, tool);
  return moveEntries(active, to, from);
}
