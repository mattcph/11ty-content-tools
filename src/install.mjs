import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { parse } from 'acorn';
import { loadConfig } from './core/config.mjs';
import { exists, InputError, sitePath } from './core/files.mjs';
import { installFrontend, findPageLayout } from './frontend.mjs';

// `notes` are what the site still needs before it works; `advice` is what it may want, such as its own layouts, feed links and a sitemap with these pages in it.
// `offers` are the pieces of that advice the command can do itself, each with an id that `add` takes: the feed links in the site's layout, and the pages in its sitemap.
// Sets a site up to use the toolkit. It adds the files a site needs and makes two small, repeatable edits, and it never replaces a file
// that is already there. With dryRun it writes nothing and returns the same lists, so a caller can show the plan before anything happens.
// The package itself is not added to package.json here: this command runs from the installed package, so npm has already done that.

const kinds = {
  news: { data: 'newsData', layout: 'news' },
  events: { data: 'eventData', layout: 'event' },
  blog: { data: 'blogData', layout: 'blog' },
  products: { data: 'productData', layout: 'products' },
  members: { data: 'memberData', layout: 'member' }
};
// What a plain install sets up. A site that already has a page that lists one of these keeps it: nothing is written over it.
const defaultCollections = ['news', 'events', 'blog', 'products', 'members'];
const configFiles = ['eleventy.config.js', 'eleventy.config.mjs'];
const sitemapFiles = ['sitemap.11ty.js', 'sitemap.xml.njk', 'sitemap.njk'];
const placeholderUrl = 'https://example.test';
const pluginPath = 'tools/editorial/plugin.mjs';
const ignoreLine = /^\.content-tools\/?\s*$/m;
const ignoreBlock = '# >>> 11ty content tools (managed block)\n.content-tools/\n# <<< 11ty content tools\n';
// The links that let feed readers and browsers find the feeds. The same line is in docs/frontend.md, under Feed links.
export const feedLinksSnippet = '{% for feed in contentTools.feeds %}<link rel="alternate" type="application/rss+xml" title="{{ feed.label | escape }}" href="{{ feed.path | escape }}">{% endfor %}';
export const offerIds = ['feed-links', 'sitemap'];

const pluginFile = (collections, sitemap) => `import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentPlugin, loadConfigs } from '11ty-content-tools/eleventy';
import { frontendPlugin } from '11ty-content-tools/frontend';
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const settings = await loadConfigs(root, [${collections.map(key => `'${key}'`).join(', ')}]);
export default function editorial(config, site = {}) {
  contentPlugin(config, { settings, preview: Boolean(site.edit) || process.env.CONTENT_TOOLS_PREVIEW === '1', sitemap: ${sitemap} });
  frontendPlugin(config, { settings });
}
`;
const dataFile = (key, settings) => `import { ${kinds[key].data} } from '11ty-content-tools/eleventy';
export default ${kinds[key].data}({ layout: 'content-tools/${kinds[key].layout}.njk', urlPrefix: '${settings.urlPrefix}' });
`;
// The levels a new Members tool starts with, for a site that has no levels file of its own. The site edits the file; the form's Level choice reads it.
const starterLevels = `${JSON.stringify({
  sustaining: { label: 'Sustaining', showLogo: true, logoSize: 'large', order: 1 },
  'level-a': { label: 'Level A', showLogo: true, logoSize: 'large', order: 2 },
  'level-b': { label: 'Level B', showLogo: true, logoSize: 'small', order: 3 },
  'level-c': { label: 'Level C', showLogo: true, logoSize: 'small', order: 4 },
  observer: { label: 'Observer', showLogo: false, logoSize: 'small', order: 5 }
}, null, 2)}\n`;
// The choices a new Products tool starts with, for a site that has none: no manufacturers (the form adds them) and the lifecycle labels the public pages use.
const starterManufacturers = '{}\n';
const starterTaxonomy = `${JSON.stringify({ productTypes: { product: 'Product' }, statuses: { current: 'Current', discontinued: 'Discontinued', archived: 'Archived' } }, null, 2)}\n`;
const landingPage = (key, settings) => key === 'members' ? `---
layout: content-tools/members-listing.njk
title: ${settings.label}
contentType: listing
eleventyExcludeFromCollections: true
collectionKey: members
permalink: ${settings.urlPrefix}
---
` : key === 'events' ? `---
layout: content-tools/events-listing.njk
title: ${settings.label}
contentType: listing
eleventyExcludeFromCollections: true
collectionKey: events
eventsView: upcoming
permalink: ${settings.urlPrefix}
---
` : key === 'products' ? `---
layout: content-tools/product-listing.njk
title: ${settings.label}
contentType: listing
eleventyExcludeFromCollections: true
collectionKey: products
permalink: ${settings.urlPrefix}
---
` : `---
layout: content-tools/listing.njk
title: ${settings.label}
contentType: listing
eleventyExcludeFromCollections: true
collectionKey: ${key}
pagination:
  data: collections.${key}
  size: 12
  alias: entries
permalink: ${settings.urlPrefix}{% if pagination.pageNumber > 0 %}page/{{ pagination.pageNumber + 1 }}/{% endif %}
---
`;

// A plugin file made before the package served its own templates does not register them, and a build with it stops at the first layout. Adds the import and the call.
export function addFrontendToPlugin(text) {
  if (/\bfrontendPlugin\b/.test(text)) return { text, done: 'kept' };
  const call = /^([ \t]*)contentPlugin\(config, \{[^\n]*\}\);[ \t]*$/m.exec(text), line = /^import \{[^}\n]*\} from '11ty-content-tools\/eleventy';[ \t]*$/m.exec(text);
  if (!call || !line) return { text, done: 'manual' };
  const withCall = text.slice(0, call.index + call[0].length) + `\n${call[1]}frontendPlugin(config, { settings });` + text.slice(call.index + call[0].length);
  const at = line.index + line[0].length;
  return { text: withCall.slice(0, at) + "\nimport { frontendPlugin } from '11ty-content-tools/frontend';" + withCall.slice(at), done: 'edited' };
}

// Adds collections to the list a plugin file made by this command loads. A file written some other way is left alone and said in a note.
export function addCollectionsToPlugin(text, collections) {
  const list = /(loadConfigs\(root,\s*\[)([^\]]*)(\]\))/.exec(text);
  if (!list) return { text, done: 'manual' };
  const have = [...list[2].matchAll(/['"]([\w-]+)['"]/g)].map(match => match[1]);
  const missing = collections.filter(key => !have.includes(key));
  if (!missing.length) return { text, done: 'kept' };
  const joined = [...have, ...missing].map(key => `'${key}'`).join(', ');
  return { text: text.slice(0, list.index) + list[1] + joined + list[3] + text.slice(list.index + list[0].length), done: 'edited' };
}

async function readIf(root, path) {
  const file = await sitePath(root, path);
  return await exists(file) ? readFile(file, 'utf8') : null;
}

// The address the site is published at, read as text from where sites keep it: site.config.mjs, then the site's data file, then
// package.json's homepage. A key named url or siteUrl wins over any other address in the file. Nothing is run, and an address that
// is a stand-in (localhost, example, .test) is passed over.
const addressKey = /\b(?:siteUrl|url|homepage)\b['"]?\s*[:=]\s*(?:[^'"\n]*\|\|\s*)?['"](https?:\/\/[^'"\s]+)['"]/;
const anyAddress = /['"`\s](https?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?)/i;
const standIn = /(^|\.)(localhost|example\.\w+|test)$/i;
export async function findSiteUrl(root, source) {
  for (const path of ['site.config.mjs', `${source}/_data/site.js`, `${source}/_data/site.mjs`, `${source}/_data/site.json`, 'package.json']) {
    const text = await readIf(root, path).catch(() => null);
    if (text === null) continue;
    for (const pattern of [addressKey, anyAddress]) {
      const found = pattern.exec(text)?.[1];
      if (!found) continue;
      try {
        const origin = new URL(found).origin;
        if (!standIn.test(new URL(origin).hostname)) return origin;
      } catch { /* not an address */ }
      break;
    }
  }
  return '';
}

// Does any file of the site's own includes (not the package's templates) contain this text?
async function includesText(root, source, text) {
  const folder = await sitePath(root, `${source}/_includes`);
  if (!await exists(folder)) return false;
  for (const name of await readdir(folder, { recursive: true })) {
    if (name.split('/')[0] === 'content-tools' || !/\.(njk|html|md)$/.test(name)) continue;
    if ((await readFile(join(folder, name), 'utf8').catch(() => '')).includes(text)) return true;
  }
  return false;
}

// Does any page already list this collection? A site with its own landing page keeps it and gets no second one.
async function hasLanding(root, source, key) {
  const folder = await sitePath(root, source);
  if (!await exists(folder)) return false;
  const names = (await readdir(folder, { recursive: true })).filter(name => /\.(njk|md|html)$/.test(name) && !name.split('/').includes('node_modules')).slice(0, 5000);
  for (const name of names) {
    const text = await readFile(join(folder, name), 'utf8').catch(() => '');
    if (new RegExp(`^collectionKey:\\s*['"]?${key}['"]?\\s*$`, 'm').test(text)) return true;
  }
  return false;
}

// Adds the plugin to a config that lists its plugins in `const plugins = [...]`. Anything else is left alone and said in a note.
export function addPluginToConfig(text) {
  let program;
  // The words of a comment do not count: the config the migration writes says in a comment that the installer adds its "editorial" plugin.
  let code = text;
  try { program = parse(text, { ecmaVersion: 'latest', sourceType: 'module', onComment: (block, body, start, end) => { code = code.slice(0, start) + ' '.repeat(end - start) + code.slice(end); } }); }
  catch { return { text, done: 'manual' }; }
  const imports = program.body.filter(node => node.type === 'ImportDeclaration');
  if (imports.some(node => String(node.source.value).replace(/^\.\//, '') === pluginPath)) return { text, done: 'kept' };
  const declarations = program.body.filter(node => node.type === 'VariableDeclaration' && ['const', 'let'].includes(node.kind))
    .flatMap(node => node.declarations).filter(node => node.id.type === 'Identifier' && node.id.name === 'plugins');
  const list = declarations.length === 1 ? declarations[0].init : null;
  if (!imports.length || /\beditorial\b/.test(code)) return { text, done: 'manual' };
  let insertions;
  if (list?.type === 'ArrayExpression') {
    if (list.elements.some(node => node === null)) return { text, done: 'manual' };
    const last = list.elements.at(-1);
    insertions = [{ at: last?.end ?? list.start + 1, text: `${last ? ', ' : ''}editorial` }];
  } else {
    // A site on the SCMS engine has no plugin list of its own: its config is `export default scms()`, or `scms({ ... })`, and the plugins are an option of that call.
    const call = program.body.find(node => node.type === 'ExportDefaultDeclaration' && node.declaration.type === 'CallExpression' && node.declaration.callee.type === 'Identifier' && node.declaration.callee.name === 'scms')?.declaration;
    if (!call || call.arguments.length > 1) return { text, done: 'manual' };
    const [options] = call.arguments;
    if (!options) insertions = [{ at: call.end - 1, text: '{ plugins: [editorial] }' }];
    else if (options.type !== 'ObjectExpression' || options.properties.some(node => node.type !== 'Property' || node.computed)) return { text, done: 'manual' };
    else {
      const plugins = options.properties.find(node => (node.key.name ?? node.key.value) === 'plugins');
      if (!plugins) insertions = [{ at: options.start + 1, text: ` plugins: [editorial]${options.properties.length ? ',' : ' '}` }];
      else if (plugins.value.type !== 'ArrayExpression' || plugins.value.elements.some(node => node === null)) return { text, done: 'manual' };
      else { const last = plugins.value.elements.at(-1); insertions = [{ at: last?.end ?? plugins.value.start + 1, text: `${last ? ', ' : ''}editorial` }]; }
    }
  }
  insertions.push({ at: imports.at(-1).end, text: `\nimport editorial from './${pluginPath}';` });
  const edited = insertions.sort((left, right) => right.at - left.at).reduce((code, insert) => code.slice(0, insert.at) + insert.text + code.slice(insert.at), text);
  return { text: edited, done: 'edited' };
}

// The first file of the site's own code (its path from the site's folder) that makes a collection called `name`, if there is one. Two collections with
// one name stop Eleventy at its start. What is not the site's own code (its packages, its output, the editor's config, hidden folders) is not looked at.
const leftOut = new Set(['node_modules', 'dist', '_site', 'editor']);
export async function ownCollectionFile(root, name) {
  const pattern = new RegExp(`addCollection\\(\\s*['"\`]${name}['"\`]`);
  let read = 0;
  async function walk(folder, depth) {
    if (depth > 6) return null;
    let entries;
    try { entries = (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name)); } catch { return null; }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || leftOut.has(entry.name)) continue;
        const found = await walk(path, depth + 1);
        if (found) return found;
      } else if (entry.isFile() && /\.(m?js|cjs)$/.test(entry.name)) {
        if (++read > 2000) return null;
        const text = await readFile(path, 'utf8').catch(() => '');
        if (text.length < 1 << 20 && pattern.test(text.split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n'))) return path.slice(root.length + 1).split(sep).join('/');
      }
    }
    return null;
  }
  return walk(root, 0);
}

// Puts the feed links in the head of a layout, on a line of their own just before </head>. A layout with no </head>, or with more than one, is not guessed at.
export function addFeedLinksToLayout(text) {
  if (text.includes('contentTools.feeds')) return { text, done: 'kept' };
  if ((text.match(/<\/head>/gi) || []).length !== 1) return { text, done: 'manual' };
  const own = /^([ \t]*)<\/head>/im.exec(text);
  if (own) return { text: `${text.slice(0, own.index)}${own[1]}  ${feedLinksSnippet}\n${text.slice(own.index)}`, done: 'edited' };
  const at = text.search(/<\/head>/i);
  return { text: `${text.slice(0, at)}${feedLinksSnippet}${text.slice(at)}`, done: 'edited' };
}

// Turns on the sitemap merge in a plugin file: the site's own sitemap.xml stays as it is, and the pages of the tools that it does not list are added when the site is built.
export function addSitemapMergeToPlugin(text) {
  if (/\bsitemap:\s*['"]merge['"]/.test(text)) return { text, done: 'kept' };
  const line = /^([ \t]*contentPlugin\(config, \{[^\n]*\bsitemap:\s*)false\b/m.exec(text);
  if (!line) return { text, done: 'manual' };
  return { text: `${text.slice(0, line.index)}${line[1]}'merge'${text.slice(line.index + line[0].length)}`, done: 'edited' };
}

export async function installSite(site, { collections: asked = defaultCollections, landing = true, dryRun = false, siteUrl = '', add: toAdd = [] } = {}) {
  let collections = asked;
  for (const id of toAdd) if (!offerIds.includes(id)) throw new InputError(`Choose ${offerIds.join(' or ')}. ${id} is not something this command adds.`);
  for (const key of collections) if (!kinds[key]) throw new InputError(`Choose news, events, blog, products or members. ${key} is not set up by this command.`);
  if (siteUrl && !/^https?:\/\/[^/@\s]+(\/.*)?$/.test(siteUrl)) throw new InputError('The site address must start with http:// or https://.');
  const root = await realpath(site);
  const plan = { dryRun, layout: null, created: [], changed: [], kept: [], notes: [], advice: [], offers: [] };
  // A tool whose collection the site already makes is left out, and the note says which file has it.
  const clashes = (await Promise.all(collections.map(async key => [key, await ownCollectionFile(root, key)]))).filter(([, file]) => file);
  if (clashes.length) {
    collections = collections.filter(key => !clashes.some(([name]) => name === key));
    for (const [key, file] of clashes) plan.notes.push(`${key[0].toUpperCase()}${key.slice(1)} was not set up: ${file} already makes a collection called ${key}, and two collections with one name stop the site from starting. Take that out of ${file} first, or leave ${key[0].toUpperCase()}${key.slice(1)} out.`);
    if (!collections.length) return plan;
  }
  // What is written last (`last`): the data file of each collection. It is the site's record that the collection is set up, and a clone of the site carries it, so a run
  // that stops part way must not have written one. The plan says what will be made in the order it is asked, and the files are written when everything else is done.
  const later = [];
  const add = async (path, text, { last = false } = {}) => {
    const file = await sitePath(root, path);
    if (await exists(file)) { plan.kept.push(path); return false; }
    plan.created.push(path);
    const write = async () => { await mkdir(dirname(file), { recursive: true }); await writeFile(file, text); };
    if (!dryRun) { if (last) later.push(write); else await write(); }
    return true;
  };
  const edit = async (path, text, what) => {
    // A file this run made is not also reported as changed, and a file changed twice is reported once.
    const earlier = plan.changed.find(item => item.path === path);
    if (earlier) earlier.what = `${earlier.what} ${what}`; else if (!plan.created.includes(path)) plan.changed.push({ path, what });
    if (!dryRun) await writeFile(await sitePath(root, path), text);
  };

  const all = await Promise.all(collections.map(key => loadConfig(root, key)));
  const settings = Object.fromEntries(all.map(item => [item.collection, item]));
  const source = all[0]?.source || 'src';
  const name = JSON.parse(await readIf(root, 'package.json') || '{}').name;

  // The feeds need the site's address and the build stops without one, so a new config always has one: the one given, or an obvious stand-in.
  const address = siteUrl || await findSiteUrl(root, source);
  const written = await add('content-tools.config.json', `${JSON.stringify({ schema: 1, source, ...(name ? { siteName: name } : {}), siteUrl: address || placeholderUrl }, null, 2)}\n`);
  const current = settings[collections[0]]?.siteUrl;
  if (written ? !address : !current || new URL(current).hostname === new URL(placeholderUrl).hostname) plan.notes.push(`Set siteUrl in content-tools.config.json to ${address && !written ? address : 'the address the site is published at'}. The feeds use it, and the build stops without one.`);
  const sitemaps = await Promise.all(sitemapFiles.map(async file => ({ path: `${source}/${file}`, text: await readIf(root, `${source}/${file}`) })));
  const ownSitemap = sitemaps.find(item => item.text !== null);
  const plugin = await readIf(root, pluginPath);
  if (plugin === null) await add(pluginPath, pluginFile(collections, !ownSitemap));
  else {
    const patched = addCollectionsToPlugin(plugin, collections);
    const withFrontend = addFrontendToPlugin(patched.done === 'manual' ? plugin : patched.text);
    const notes = [];
    if (patched.done === 'edited') notes.push(`Added ${collections.filter(key => !plugin.includes(`'${key}'`)).join(', ')} to the collections it loads.`);
    if (withFrontend.done === 'edited') notes.push('Registered the package templates and styles (frontendPlugin).');
    if (notes.length) await edit(pluginPath, withFrontend.text, notes.join(' '));
    else plan.kept.push(pluginPath);
    if (patched.done === 'manual') plan.notes.push(`${pluginPath} was not written by this command, so ${collections.join(', ')} were not added to it. Add them to its loadConfigs list.`);
    if (withFrontend.done === 'manual') plan.notes.push(`${pluginPath} does not register the package templates. Add: import { frontendPlugin } from '11ty-content-tools/frontend'; and frontendPlugin(config, { settings }); next to contentPlugin.`);
  }
  for (const key of collections) {
    await add(`${source}/${settings[key].folder}/${key}.11tydata.js`, dataFile(key, settings[key]), { last: true });
    if (key === 'members') await add(settings[key].levels, starterLevels);
    if (key === 'products') { await add(settings[key].manufacturers, starterManufacturers); await add(settings[key].taxonomy, starterTaxonomy); }
    if (!landing) continue;
    if (await hasLanding(root, source, key)) plan.kept.push(`${source}/ (a page that lists ${key})`);
    else {
      await add(`${source}/${settings[key].folder}/index.njk`, landingPage(key, settings[key]));
    }
  }
  const pageLayout = await findPageLayout(root, source);
  // Only the page file is written, because it holds the site's layout. The package serves the other templates and the styles itself; `content-tools eject` copies any of them to change it.
  const frontend = await installFrontend(root, { dryRun, pageLayout, only: ['templates/page.njk'] });
  // Where the tools' pages are drawn: inside the site's own layout, or on the package's plain page. Changing it is one line of content-tools/page.njk.
  plan.layout = pageLayout ? `${source}/_includes/${pageLayout}` : null;
  if (!pageLayout) plan.advice.push(`No page layout of the site was found, so the pages of the tools use their own plain page. To use the site's layout, change the layout line of ${source}/_includes/content-tools/page.njk to its path inside _includes.`);
  plan.created.push(...frontend.created); plan.kept.push(...frontend.kept);

  const configName = (await Promise.all(configFiles.map(async file => await readIf(root, file) === null ? null : file))).find(Boolean);
  if (!configName) plan.notes.push(`This site has no ${configFiles.join(' or ')}. In your Eleventy config, add: import editorial from './${pluginPath}'; and eleventyConfig.addPlugin(editorial);`);
  else {
    const patched = addPluginToConfig(await readIf(root, configName));
    if (patched.done === 'kept') plan.kept.push(configName);
    else if (patched.done === 'edited') await edit(configName, patched.text, `Imported ${pluginPath} and added it to plugins.`);
    else plan.notes.push(`${configName} does not list its plugins in a "const plugins = [...]" line, so it was not changed. Add: import editorial from './${pluginPath}'; and eleventyConfig.addPlugin(editorial);`);
  }

  const ignore = await readIf(root, '.gitignore');
  if (ignore !== null && ignoreLine.test(ignore)) plan.kept.push('.gitignore');
  else if (ignore === null) await add('.gitignore', ignoreBlock);
  else await edit('.gitignore', `${ignore}${ignore.endsWith('\n') ? '' : '\n'}\n${ignoreBlock}`, 'Added .content-tools/ to the ignored files.');

  const dependencies = JSON.parse(await readIf(root, 'package.json') || '{}');
  if (!{ ...dependencies.dependencies, ...dependencies.devDependencies }['11ty-content-tools']) plan.notes.push('package.json does not list 11ty-content-tools. Add it with npm install --save-dev, using the address you installed it from.');
  // What is still open, looked for in the site each time, so a note goes away once it is done.
  const layoutsFolder = `${source}/_includes/layouts`;
  const ownLayouts = await exists(await sitePath(root, layoutsFolder));
  const dataFiles = await Promise.all(collections.map(async key => {
    const path = `${source}/${settings[key].folder}/${key}.11tydata.js`;
    return { path, text: await readIf(root, path) ?? dataFile(key, settings[key]) };
  }));
  const plain = dataFiles.filter(item => /layout:\s*'content-tools\//.test(item.text)), own = dataFiles.filter(item => !plain.includes(item));
  if (ownLayouts && plain.length && !pageLayout) plan.advice.push(`${plain.map(item => item.path).join(', ')} use${plain.length === 1 ? 's' : ''} the plain templates in ${source}/_includes/content-tools. To use your own page layout, change the layout line in ${plain.length === 1 ? 'it' : 'each'}.`);
  if ((own.length || pageLayout) && !await includesText(root, source, 'contentTools.feeds')) {
    // The layout the tools' pages are drawn in, else the usual one. The links go in the one that has a head to put them in.
    const candidates = [...new Set([pageLayout && `${source}/_includes/${pageLayout}`, `${layoutsFolder}/base.njk`].filter(Boolean))];
    let target = null;
    for (const path of candidates) { const text = await readIf(root, path); if (text !== null && addFeedLinksToLayout(text).done === 'edited') { target = { path, text }; break; } }
    const named = target?.path ?? (await readIf(root, `${layoutsFolder}/base.njk`) === null ? `your layout in ${layoutsFolder}` : `${layoutsFolder}/base.njk`);
    const advice = `The feed links are not in your page layout yet. Add them to the head of ${named}. Until then the feeds still work, but feed readers and browsers cannot find them. The snippet is in node_modules/11ty-content-tools/docs/frontend.md, under Feed links.`;
    if (target && toAdd.includes('feed-links')) await edit(target.path, addFeedLinksToLayout(target.text).text, 'Added the feed links to the head, so feed readers and browsers can find the feeds.');
    else {
      plan.advice.push(advice);
      if (target) plan.offers.push({ id: 'feed-links', label: 'Feed links', button: 'Add feed links', path: target.path, advice, text: `Feed readers and browsers cannot find the feeds yet, because ${target.path} has no links to them. Adding puts one line in its head.` });
      else if (toAdd.includes('feed-links')) plan.notes.push(`The feed links were not added: ${named} was not found, or its head could not be found in it. Add them by hand: the snippet is in node_modules/11ty-content-tools/docs/frontend.md, under Feed links.`);
    }
  }
  // A sitemap the site makes itself keeps its file. The plugin adds the pages of the tools that it does not list when the site is built (sitemap: 'merge' in the plugin file), so nothing of the site's is edited.
  const pluginText = await readIf(root, pluginPath) ?? pluginFile(collections, !ownSitemap);
  if (ownSitemap && !/sitemapXml|publicEntries/.test(ownSitemap.text) && addSitemapMergeToPlugin(pluginText).done !== 'kept') {
    const merge = addSitemapMergeToPlugin(pluginText);
    const advice = `${ownSitemap.path} does not use publicEntries or sitemapXml, so your News, Events and Blog pages may be missing from sitemap.xml and search engines may not find them. To list them, use both from 11ty-content-tools/eleventy in it.`;
    if (merge.done === 'edited' && toAdd.includes('sitemap')) await edit(pluginPath, merge.text, `Turned on the sitemap merge: when the site is built, the pages of the tools that ${ownSitemap.path} does not list are added to sitemap.xml, and any marked noindex are taken out. ${ownSitemap.path} is not changed.`);
    else {
      plan.advice.push(advice);
      if (merge.done === 'edited') plan.offers.push({ id: 'sitemap', label: 'Sitemap', button: 'Add the pages to the sitemap', path: pluginPath, advice, text: `${ownSitemap.path} may not list the News, Events and Blog pages. Adding makes the build put them right in sitemap.xml: the entries and list pages it is missing are added, and any marked noindex are taken out. ${ownSitemap.path} itself is not changed.` });
      else if (toAdd.includes('sitemap')) plan.notes.push(`The sitemap merge was not turned on: ${pluginPath} was not written by this command. Set sitemap: 'merge' in its contentPlugin call, or use publicEntries and sitemapXml in ${ownSitemap.path}.`);
    }
  }
  // Everything that could stop the run is done: now the data files, so a site reads as having a collection set up only when the run got this far.
  for (const write of later) await write();
  return plan;
}
