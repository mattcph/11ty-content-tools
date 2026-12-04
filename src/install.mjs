import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { loadConfig } from './core/config.mjs';
import { exists, InputError, sitePath } from './core/files.mjs';
import { installFrontend } from './frontend.mjs';

// Sets a site up to use the toolkit. It adds the files a site needs and makes two small, repeatable edits, and it never replaces a file
// that is already there. With dryRun it writes nothing and returns the same lists, so a caller can show the plan before anything happens.
// The package itself is not added to package.json here: this command runs from the installed package, so npm has already done that.

const kinds = {
  news: { data: 'newsData', layout: 'news' },
  events: { data: 'eventData', layout: 'event' },
  blog: { data: 'blogData', layout: 'blog' }
};
const configFiles = ['eleventy.config.js', 'eleventy.config.mjs'];
const sitemapFiles = ['sitemap.11ty.js', 'sitemap.xml.njk', 'sitemap.njk'];
const placeholderUrl = 'https://example.test';
const pluginPath = 'tools/editorial/plugin.mjs';
const ignoreLine = /^\.content-tools\/?\s*$/m;
const ignoreBlock = '# >>> 11ty content tools (managed block)\n.content-tools/\n# <<< 11ty content tools\n';

const pluginFile = (collections, sitemap) => `import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentPlugin, loadConfigs } from '11ty-content-tools/eleventy';
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const settings = await loadConfigs(root, [${collections.map(key => `'${key}'`).join(', ')}]);
export default function editorial(config, site = {}) {
  contentPlugin(config, { settings, preview: Boolean(site.edit) || process.env.CONTENT_TOOLS_PREVIEW === '1', sitemap: ${sitemap} });
}
`;
const dataFile = (key, settings) => `import { ${kinds[key].data} } from '11ty-content-tools/eleventy';
export default ${kinds[key].data}({ layout: 'content-tools/${kinds[key].layout}.njk', urlPrefix: '${settings.urlPrefix}' });
`;
const landingPage = (key, settings) => `---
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

async function readIf(root, path) {
  const file = await sitePath(root, path);
  return await exists(file) ? readFile(file, 'utf8') : null;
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
  if (text.includes(pluginPath)) return { text, done: 'kept' };
  const list = /^(\s*(?:const|let)\s+plugins\s*=\s*\[)([^\]]*)(\])/m.exec(text);
  const imports = [...text.matchAll(/^import\s.+$/gm)];
  if (!list || !imports.length || /\beditorial\b/.test(text)) return { text, done: 'manual' };
  const body = list[2].replace(/\s+$/, '');
  const listed = text.slice(0, list.index) + list[1] + (body.trim() ? `${body}, editorial` : 'editorial') + list[3] + text.slice(list.index + list[0].length);
  const last = [...listed.matchAll(/^import\s.+$/gm)].at(-1), at = last.index + last[0].length;
  return { text: `${listed.slice(0, at)}\nimport editorial from './${pluginPath}';${listed.slice(at)}`, done: 'edited' };
}

export async function installSite(site, { collections = Object.keys(kinds), landing = true, dryRun = false, siteUrl = '' } = {}) {
  for (const key of collections) if (!kinds[key]) throw new InputError(`Choose news, events or blog. ${key} is not set up by this command.`);
  if (siteUrl && !/^https?:\/\/[^/@\s]+(\/.*)?$/.test(siteUrl)) throw new InputError('The site address must start with http:// or https://.');
  const root = await realpath(site);
  const plan = { dryRun, created: [], changed: [], kept: [], notes: [] };
  const add = async (path, text) => {
    const file = await sitePath(root, path);
    if (await exists(file)) { plan.kept.push(path); return false; }
    plan.created.push(path);
    if (!dryRun) { await mkdir(dirname(file), { recursive: true }); await writeFile(file, text); }
    return true;
  };
  const edit = async (path, text, what) => {
    plan.changed.push({ path, what });
    if (!dryRun) await writeFile(await sitePath(root, path), text);
  };

  const all = await Promise.all(collections.map(key => loadConfig(root, key)));
  const settings = Object.fromEntries(all.map(item => [item.collection, item]));
  const source = all[0]?.source || 'src';
  const name = JSON.parse(await readIf(root, 'package.json') || '{}').name;

  // The feeds need the site's address and the build stops without one, so a new config always has one: the one given, or an obvious stand-in.
  const written = await add('content-tools.config.json', `${JSON.stringify({ schema: 1, source, ...(name ? { siteName: name } : {}), siteUrl: siteUrl || placeholderUrl }, null, 2)}\n`);
  if (written ? !siteUrl : !settings[collections[0]]?.siteUrl) plan.notes.push('Set siteUrl in content-tools.config.json to the address the site is published at. The feeds use it, and the build stops without one.');
  const sitemaps = await Promise.all(sitemapFiles.map(async file => ({ path: `${source}/${file}`, text: await readIf(root, `${source}/${file}`) })));
  const ownSitemap = sitemaps.find(item => item.text !== null);
  await add(pluginPath, pluginFile(collections, !ownSitemap));
  for (const key of collections) {
    await add(`${source}/${settings[key].folder}/${key}.11tydata.js`, dataFile(key, settings[key]));
    if (!landing) continue;
    if (await hasLanding(root, source, key)) plan.kept.push(`${source}/ (a page that lists ${key})`);
    else await add(`${source}/${settings[key].folder}/index.njk`, landingPage(key, settings[key]));
  }
  const frontend = await installFrontend(root, { dryRun });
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
  if (ownLayouts && plain.length) plan.notes.push(`${plain.map(item => item.path).join(', ')} use${plain.length === 1 ? 's' : ''} the plain templates in ${source}/_includes/content-tools. To use your own page layout, change the layout line in ${plain.length === 1 ? 'it' : 'each'}.`);
  if (own.length && !await includesText(root, source, 'contentTools.feeds')) plan.notes.push(`The feed links are not in your page layout yet. Add them to the head of ${await readIf(root, `${layoutsFolder}/base.njk`) === null ? `your layout in ${layoutsFolder}` : `${layoutsFolder}/base.njk`}. The snippet is in node_modules/11ty-content-tools/docs/frontend.md, under Feed links.`);
  if (ownSitemap && !/sitemapXml|publicEntries/.test(ownSitemap.text)) plan.notes.push(`${ownSitemap.path} does not list your News, Events and Blog pages. Use publicEntries and sitemapXml from 11ty-content-tools/eleventy in it.`);
  return plan;
}
