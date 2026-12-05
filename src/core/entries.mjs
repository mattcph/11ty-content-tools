// The entries of a tool as a host that lists them (SCMS's Entries tab) needs them, and where they are: the one description of the data file that the installer
// writes (`urlPrefix` in `<folder>/<tool>.11tydata.js`) and of the setting that must say the same (`collections.<tool>.urlPrefix` in content-tools.config.json).
import { readdir, readFile } from 'node:fs/promises';
import { exists, sitePath } from './files.mjs';
import { listRecords } from './records.mjs';

const settingsName = 'content-tools.config.json';
// The tool's own rule for an address that holds entries (core/config.mjs).
const folderAddress = /^\/(?!\/)[a-zA-Z0-9/_-]*\/$/;
const prefixLine = /(\burlPrefix\s*:\s*)(['"])([^'"\r\n]*)\2/g;
const sameFolder = (left, right) => left.replace(/\/+$/, '') === right.replace(/\/+$/, '');
const dateFields = { news: 'date', blog: 'date', events: 'starts' };

export const dataFilePath = settings => `${settings.source}/${settings.folder}/${settings.collection}.11tydata.js`;

async function readIf(root, path) {
  const file = await sitePath(root, path);
  return await exists(file) ? readFile(file, 'utf8') : null;
}

// The one `urlPrefix` the installer's data file has, or nothing for a file that is not that one (the person's own, which sets its own addresses).
export function prefixIn(text) {
  if (!text.includes('11ty-content-tools')) return null;
  const found = [...text.matchAll(prefixLine)];
  const [only] = found;
  return found.length === 1 && only ? { index: only.index, whole: only[0], lead: only[1] ?? '', quote: only[2] ?? "'", value: only[3] ?? '' } : null;
}

// Whether the tool is set up in the site: its data file is there.
export async function isSetUp(settings) {
  return exists(await sitePath(settings.root, dataFilePath(settings)));
}

// The address the tool's entries are under, when its data file is the installer's. Empty when it is not, or the tool is not set up.
export async function entriesAt(settings) {
  const text = await readIf(settings.root, dataFilePath(settings));
  return (text !== null && prefixIn(text)?.value) || '';
}

// The tool's entries for a list: newest first (products by title), at most `limit`, and how many there are in all.
export async function listEntries(settings, { limit = 1000 } = {}) {
  // A data file of the person's own sets its own addresses, so none is known from it; the settings can say where the entries are (`urlPrefix`, when the site gives it).
  const prefix = (await entriesAt(settings)) || (settings.urlPrefixSet ? settings.urlPrefix : '');
  const field = dateFields[settings.collection];
  const records = await listRecords(settings);
  const entries = records.map(record => ({
    key: `entry:${settings.collection}:${record.slug}`, tool: settings.collection, slug: record.slug, title: record.title,
    status: record.sample ? 'sample' : record.draft === true ? 'draft' : 'published',
    date: field ? record[field] || '' : '',
    url: record.permalink.startsWith('/') ? record.permalink : prefix ? `${prefix}${record.slug}/` : '',
    path: `${settings.source}/${settings.folder}/${record.slug}.md`,
    // A tool that groups its entries (members, by level) says the group of each, for the list that shows them.
    ...(settings.collection === 'members' ? { group: settings.lookups?.levels?.[record.level]?.label || '' } : {})
  }));
  return { entries: entries.slice(0, limit), total: entries.length };
}

// The settings with the tool's `urlPrefix` (and its `landingUrl`, when the settings give one) set to the address. No write when they already say it.
async function settingsFor(root, tool, address) {
  const before = await readIf(root, settingsName);
  if (before === null) return { note: `${settingsName} is not in the site, so the entries stay where they are.` };
  let data;
  try { data = JSON.parse(before); } catch { return { note: `${settingsName} can not be read, so the entries stay where they are.` }; }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return { note: `${settingsName} can not be read, so the entries stay where they are.` };
  const collections = data.collections && typeof data.collections === 'object' && !Array.isArray(data.collections) ? data.collections : {};
  const current = collections[tool] && typeof collections[tool] === 'object' && !Array.isArray(collections[tool]) ? collections[tool] : {};
  const landing = Object.hasOwn(current, 'landingUrl');
  if (current.urlPrefix === address && (!landing || current.landingUrl === address)) return { write: null };
  data.collections = { ...collections, [tool]: { ...current, urlPrefix: address, ...(landing ? { landingUrl: address } : {}) } };
  const indent = /^[ \t]+(?=")/m.exec(before)?.[0] ?? '  ';
  return { write: { path: settingsName, before, after: `${JSON.stringify(data, null, indent)}${before.endsWith('\n') ? '\n' : ''}` } };
}

// The writes that put a tool's entries under `to`, the address of the page that lists them. `from` is the address that page had: the entries follow it only
// when they were under it (a site whose entries are somewhere else on purpose keeps them there). A new page has no `from`, so the entries come to it.
// Answers { ok, writes, summary } or { ok: false, error }; the writes are { path, before, after } of text.
export async function moveEntries(settings, to, from) {
  const label = settings.label;
  const path = dataFilePath(settings);
  const text = await readIf(settings.root, path);
  if (text === null) return { ok: true, writes: [], summary: [] };
  const found = prefixIn(text);
  if (!found) return { ok: true, writes: [], summary: [`${path} sets its own addresses, so the ${label} entries stay where it puts them.`] };
  const now = found.value;
  if (sameFolder(now, to) || (from !== undefined && !sameFolder(now, from))) return { ok: true, writes: [], summary: [] };
  if (!folderAddress.test(to)) {
    return { ok: false, error: `The ${label} entries live under the address of the page that lists them, and ${to} can not hold them: use a folder address with only letters, numbers, - and _ in it, such as /${settings.collection}/.` };
  }
  const settingsWrite = await settingsFor(settings.root, settings.collection, to);
  if ('note' in settingsWrite) return { ok: true, writes: [], summary: [settingsWrite.note] };
  const after = `${text.slice(0, found.index)}${found.lead}${found.quote}${to}${found.quote}${text.slice(found.index + found.whole.length)}`;
  const writes = [{ path, before: text, after }];
  if (settingsWrite.write) writes.push(settingsWrite.write);
  const folder = await sitePath(settings.root, `${settings.source}/${settings.folder}`);
  const count = (await readdir(folder).catch(() => [])).filter(name => /\.md$/i.test(name)).length;
  const moving = count === 0 ? '' : count === 1 ? ' 1 entry moves.' : ` ${count} entries move.`;
  const named = `${path}${settingsWrite.write ? ` and ${settingsName}` : ''}`;
  const summary = from === undefined
    ? `Put the ${label} entries under ${to}: they will be at ${to}<name>/. This changes ${named}.${moving}`
    : `Move the ${label} entries with the page: ${now}<name>/ becomes ${to}<name>/. This changes ${named}. Links to the old addresses are not changed.${moving}`;
  return { ok: true, writes, summary: [summary] };
}
