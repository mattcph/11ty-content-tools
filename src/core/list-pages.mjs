import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { isPublic } from './dates.mjs';

// The pages that list a tool (News, Events, Blog, Products, Members) are left out of every collection on purpose, so a sitemap that reads the collections
// can not see them. They are found the way the installer and the app find them: a page whose front matter has `collectionKey: <tool>`, or `contentType: listing`,
// which is what the package's own list pages say they are (the Products list in the example has only that). Its address is its
// permalink, up to the first template tag, which is the first page of a paginated list. A permalink that is computed, or has no leading slash, is not guessed at.
const pageFile = /\.(njk|md|html)$/;
const skipped = new Set(['node_modules', '_includes', '_data']);

// Pages a package template makes with no file of the site's (the Events archive) say so here, as a function that gives the address when it is asked.
const registry = new WeakMap();
export const listedPages = config => registry.get(config) ?? registry.set(config, []).get(config);

function frontMatter(text) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!block) return null;
  try {
    const data = yaml.load(block[1]);
    return data && typeof data === 'object' ? data : null;
  } catch { return null; }
}

function firstPage(data) {
  if (typeof data.permalink !== 'string') return null;
  const first = data.permalink.split(/\{[{%#]/)[0];
  return /^\/.*(?:\/|\.html?)$/.test(first) ? first : null;
}

// The addresses (absolute) of the public pages that list a tool. `types` are the tools' settings; `extra` are functions that give the address of a page a package makes.
export function listPageUrls(types, { baseUrl, now = Date.now(), extra = [] } = {}) {
  if (!baseUrl || !types.length) return [];
  const { root, source } = types[0], keys = new Set(types.map(type => type.collection)), urls = new Set();
  let names = [];
  try { names = readdirSync(join(root, source), { recursive: true }); } catch { /* no source folder: no pages */ }
  for (const name of names.filter(item => pageFile.test(item) && !item.split(/[\\/]/).some(part => skipped.has(part))).slice(0, 5000)) {
    let text;
    try { text = readFileSync(join(root, source, name), 'utf8'); } catch { continue; }
    if (!/^(collectionKey|contentType):/m.test(text)) continue;
    const data = frontMatter(text);
    if (!data || !(keys.has(data.collectionKey) || data.contentType === 'listing') || !isPublic(data, now) || data.noindex || data.sitemap === false || /\bnoindex\b/i.test(String(data.robots || ''))) continue;
    const path = firstPage(data);
    if (path) urls.add(new URL(path, baseUrl).href);
  }
  for (const page of extra) {
    const path = page();
    if (path) urls.add(new URL(path, baseUrl).href);
  }
  return [...urls];
}
