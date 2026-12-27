import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { repo } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { saveRecord } from '../src/core/records.mjs';
import { installSite, addPluginToConfig, addFrontendToPlugin, addFeedLinksToLayout, addSitemapMergeToPlugin, feedLinksSnippet } from '../src/install.mjs';
import { parse } from 'acorn';

const siteConfig = `import filters from './tools/filters.mjs';
const plugins = [filters];
export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy({ 'src/assets': 'assets' });
  const site = { edit: false };
  for (const plugin of plugins) plugin(eleventyConfig, site);
  return { dir: { input: 'src', output: 'dist' }, templateFormats: ['md', 'njk', '11ty.js'], markdownTemplateEngine: false };
}
`;
async function site(t, files = {}) {
  const root = await mkdtemp(join(tmpdir(), 'content-tools-install-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'node_modules/@11ty'), { recursive: true });
  await symlink(repo, join(root, 'node_modules/11ty-content-tools'), 'dir');
  await symlink(join(repo, 'node_modules/@11ty/eleventy'), join(root, 'node_modules/@11ty/eleventy'), 'dir');
  const all = { 'package.json': JSON.stringify({ name: 'demo-site', type: 'module', devDependencies: { '11ty-content-tools': 'file:x' } }), 'eleventy.config.js': siteConfig,
    'tools/filters.mjs': 'export default () => {};\n', 'src/index.njk': '---\npermalink: /\n---\nHome\n', ...files };
  for (const [path, text] of Object.entries(all)) { await mkdir(join(root, path, '..'), { recursive: true }); await writeFile(join(root, path), text); }
  return root;
}
const tree = async root => (await readdir(root, { recursive: true })).filter(name => !name.startsWith('node_modules') && !name.startsWith('dist')).sort();

test('config insertion handles nested arrays, comments and trailing commas without creating holes or changing another list', () => {
  for (const body of ['filters,', 'filters /* keep */ ,\n', 'configure({ formats: ["md", "njk"] }),', '']) {
    const text = `import filters from './filters.mjs';\nconst options = { plugins: [filters] };\nconst plugins = [${body}];\nexport default () => options;\n`;
    const result = addPluginToConfig(text);
    assert.equal(result.done, 'edited');
    assert.ok(result.text.includes('const options = { plugins: [filters] };'));
    const program = parse(result.text, { ecmaVersion: 'latest', sourceType: 'module' });
    const list = program.body.find(node => node.type === 'VariableDeclaration' && node.declarations[0].id.name === 'plugins').declarations[0].init;
    assert.ok(list.elements.every(Boolean), 'no empty plugin is introduced');
    assert.equal(list.elements.at(-1).name, 'editorial');
    assert.equal(addPluginToConfig(result.text).done, 'kept');
  }
});

test('ambiguous, nested-only and invalid config lists are left byte-for-byte unchanged', () => {
  for (const code of [
    'function setup() { const plugins = [filters]; }',
    'const plugins = choosePlugins();', 'const plugins = [filters,,];',
    'const example = `const plugins = [filters]`;',
    '// const plugins = [filters];', 'const plugins = [',
    'const plugins = []; function editorial() {}'
  ]) {
    const text = `import filters from './filters.mjs';\n${code}\n`;
    assert.deepEqual(addPluginToConfig(text), { text, done: 'manual' });
  }
});

test('a dry run says what would be added and changed and writes nothing', async t => {
  const root = await site(t);
  const before = await tree(root);
  const plan = await installSite(root, { dryRun: true });
  assert.equal(plan.dryRun, true);
  for (const path of ['content-tools.config.json', 'tools/editorial/plugin.mjs', 'src/news/news.11tydata.js', 'src/events/events.11tydata.js', 'src/blog/blog.11tydata.js', 'src/news/index.njk', 'src/_includes/content-tools/page.njk', '.gitignore']) {
    assert.ok(plan.created.includes(path), `${path} is created`);
  }
  assert.deepEqual(plan.changed.map(item => item.path), ['eleventy.config.js']);
  assert.deepEqual(await tree(root), before);
});

test('installing adds the files and the two edits, and a second run changes nothing', async t => {
  const root = await site(t, { '.gitignore': 'node_modules/\n' });
  const plan = await installSite(root);
  assert.deepEqual(plan.changed.map(item => item.path).sort(), ['.gitignore', 'eleventy.config.js']);
  const config = await readFile(join(root, 'eleventy.config.js'), 'utf8');
  assert.match(config, /^import editorial from '\.\/tools\/editorial\/plugin\.mjs';$/m);
  assert.match(config, /const plugins = \[filters, editorial\];/);
  assert.match(await readFile(join(root, '.gitignore'), 'utf8'), /^node_modules\/\n\n# >>> 11ty content tools \(managed block\)\n\.content-tools\/\n# <<< 11ty content tools\n$/);
  const written = JSON.parse(await readFile(join(root, 'content-tools.config.json'), 'utf8'));
  assert.equal(written.siteName, 'demo-site');
  assert.equal(written.siteUrl, 'https://example.test');
  assert.ok(plan.notes.some(note => /Set siteUrl/.test(note)), 'a stand-in address is said');
  assert.match(await readFile(join(root, 'src/news/news.11tydata.js'), 'utf8'), /newsData\(\{ layout: 'content-tools\/news\.njk', urlPrefix: '\/news\/' \}\)/);
  assert.match(await readFile(join(root, 'tools/editorial/plugin.mjs'), 'utf8'), /sitemap: true/);
  const again = await installSite(root);
  assert.deepEqual(again.created, []);
  assert.deepEqual(again.changed, []);
  assert.ok(again.kept.includes('eleventy.config.js') && again.kept.includes('.gitignore'));
});

// The data file of a collection (<source>/<collection>/<collection>.11tydata.js) is the site's record that the collection is set up, and a clone of the site carries it, so the
// app reads a site as having Products or Members when the file is there. An install that stops part way must therefore not have written one: the data files are the last thing
// it writes, after the config edit and the ignore block, which are the steps that can fail (a file that can not be written).
test('an install that stops part way leaves no data file, and running it again finishes it', { skip: process.getuid?.() === 0 && 'a file mode does not stop the super user' }, async t => {
  const all = { collections: ['news', 'events', 'blog', 'products', 'members'] };
  for (const blocked of ['eleventy.config.js', '.gitignore']) {
    const root = await site(t, { '.gitignore': 'node_modules/\n' });
    await chmod(join(root, blocked), 0o444);
    await assert.rejects(installSite(root, all), /EACCES|permission/i, `${blocked} can not be written`);
    assert.deepEqual((await tree(root)).filter(name => name.endsWith('.11tydata.js')), [], `no collection looks set up after a stop at ${blocked}`);
    assert.ok(existsSync(join(root, 'tools/editorial/plugin.mjs')), 'the other files the run wrote stay: running it again keeps them');
    await chmod(join(root, blocked), 0o644);
    const plan = await installSite(root, all);
    assert.deepEqual(plan.created.filter(name => name.endsWith('.11tydata.js')).sort(), ['src/blog/blog.11tydata.js', 'src/events/events.11tydata.js', 'src/members/members.11tydata.js', 'src/news/news.11tydata.js', 'src/products/products.11tydata.js'], 'the second run writes them');
    assert.ok(plan.kept.includes('tools/editorial/plugin.mjs') && !plan.created.includes('tools/editorial/plugin.mjs'), 'and keeps what the first run wrote');
    assert.match(await readFile(join(root, 'eleventy.config.js'), 'utf8'), /editorial/, 'and the edit the first run could not make');
  }
});

test('files that are already there are kept, a site with its own landing page and sitemap gets neither', async t => {
  const root = await site(t, {
    'content-tools.config.json': '{ "schema": 1, "source": "src", "collections": { "news": { "urlPrefix": "/updates/" } } }\n',
    'src/pages/news/index.njk': '---\ntitle: News\ncollectionKey: news\n---\n',
    'src/sitemap.11ty.js': 'export default class {}\n',
    'src/_includes/layouts/base.njk': '<html><body>{{ content | safe }}</body></html>\n',
    'src/news/news.11tydata.js': '// mine\n'
  });
  const plan = await installSite(root);
  assert.ok(!plan.created.includes('content-tools.config.json'));
  assert.ok(plan.kept.includes('src/news/news.11tydata.js'));
  assert.equal(await readFile(join(root, 'src/news/news.11tydata.js'), 'utf8'), '// mine\n');
  assert.ok(!plan.created.includes('src/news/index.njk'), 'its own landing page is used');
  assert.ok(plan.created.includes('src/events/index.njk'));
  assert.match(await readFile(join(root, 'tools/editorial/plugin.mjs'), 'utf8'), /sitemap: false/);
  assert.ok(plan.advice.some(note => /^src\/sitemap\.11ty\.js does not use publicEntries or sitemapXml/.test(note)));
  assert.ok(!plan.advice.some(note => /use the plain templates/.test(note)), 'the plain templates are drawn inside the site layout, so there is nothing to change');
  assert.equal(plan.layout, 'src/_includes/layouts/base.njk');
  assert.match(await readFile(join(root, 'src/_includes/content-tools/page.njk'), 'utf8'), /^---\nlayout: layouts\/base\.njk\n---\n<link rel="stylesheet" href="\/assets\/content-tools\/content\.css">/);
  assert.ok(plan.advice.some(note => /^The feed links are not in your page layout yet\. Add them to the head of src\/_includes\/layouts\/base\.njk/.test(note)), 'news has a layout of its own, so its pages need the feed links from the site layout');
});

test('a note goes away once it is done, and a site with no layouts of its own gets none', async t => {
  const root = await site(t, { 'src/_includes/layouts/base.njk': '<html><head></head><body>{{ content | safe }}</body></html>\n', 'src/sitemap.11ty.js': 'export default class {}\n' });
  await installSite(root);
  const open = (await installSite(root)).advice;
  assert.equal(open.length, 2, 'the feed links and the sitemap are open');
  for (const key of ['news', 'events', 'blog']) await writeFile(join(root, `src/${key}/${key}.11tydata.js`), `export default { layout: 'layouts/${key}.njk' };\n`);
  await writeFile(join(root, 'src/_includes/layouts/base.njk'), '<html><head>{% for feed in contentTools.feeds %}{% endfor %}</head><body>{{ content | safe }}</body></html>\n');
  await writeFile(join(root, 'src/sitemap.11ty.js'), "import { sitemapXml } from '11ty-content-tools/eleventy';\nexport default class {}\n");
  assert.deepEqual((await installSite(root)).advice, []);
  assert.deepEqual((await installSite(await site(t))).notes, ['Set siteUrl in content-tools.config.json to the address the site is published at. The feeds use it, and the build stops without one.']);
});

test('a config that does not list its plugins in one line is not edited, and the note says what to add', async t => {
  const odd = 'import x from "y";\nexport default function (eleventyConfig) { eleventyConfig.addPlugin(x); }\n';
  const root = await site(t, { 'eleventy.config.js': odd });
  const plan = await installSite(root);
  assert.equal(await readFile(join(root, 'eleventy.config.js'), 'utf8'), odd);
  assert.ok(plan.notes.some(note => /eleventy\.config\.js does not list its plugins/.test(note) && /addPlugin\(editorial\)/.test(note)));
  assert.equal(addPluginToConfig('const plugins = [];\nimport a from "a";\n').done, 'edited');
  assert.equal(addPluginToConfig("import e from './tools/editorial/plugin.mjs';\nconst plugins = [e];\n").done, 'kept');
});

test('the word "editorial" in a comment, as the migration writes it, does not stop the plugin being added', () => {
  const text = "import a from 'a';\n// The Content Tools installer adds its editorial plugin to this list when selected.\nconst plugins = [];\n";
  const result = addPluginToConfig(text);
  assert.equal(result.done, 'edited');
  assert.match(result.text, /const plugins = \[editorial\];/);
});

test('an address given is used and not flagged, and one that is not an address is refused', async t => {
  const root = await site(t);
  const plan = await installSite(root, { siteUrl: 'https://www.example.org' });
  assert.equal(JSON.parse(await readFile(join(root, 'content-tools.config.json'), 'utf8')).siteUrl, 'https://www.example.org');
  assert.ok(!plan.notes.some(note => /Set siteUrl/.test(note)));
  await assert.rejects(installSite(await site(t), { siteUrl: 'example.org' }), /http/);
});

test('a collection this command does not set up is refused', async t => {
  await assert.rejects(installSite(await site(t), { collections: ['recipes'] }), /news, events, blog, products or members/);
});

test('the installed site builds with a list page, an entry page and the feeds', async t => {
  const root = await site(t);
  await installSite(root);
  await saveRecord(await loadConfig(root, 'news'), { data: { title: 'Hello', slug: 'hello', date: '2026-01-01T10:00', timezone: 'Europe/Copenhagen', draft: false, introduction: 'A first item.' }, body: 'Body text.', images: [] });
  const result = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(existsSync(join(root, 'dist/news/index.html')));
  assert.ok(existsSync(join(root, 'dist/news/hello/index.html')));
  assert.match(await readFile(join(root, 'dist/news/index.html'), 'utf8'), /Hello/);
  assert.ok(existsSync(join(root, 'dist/news/feed.xml')));
});

test('the command line prints the plan as JSON', async t => {
  const root = await site(t);
  const run = spawnSync(process.execPath, [join(repo, 'bin/content-tools.mjs'), 'install', '--site', root, '--dry-run', '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const plan = JSON.parse(run.stdout);
  assert.equal(plan.dryRun, true);
  assert.ok(plan.created.includes('tools/editorial/plugin.mjs'));
});

test('--root names the site folder as --site does', async t => {
  const root = await site(t);
  const run = spawnSync(process.execPath, [join(repo, 'bin/content-tools.mjs'), 'install', '--dry-run', '--json', '--root', root], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(JSON.parse(run.stdout).created.includes('tools/editorial/plugin.mjs'));
});

test('the site address is read from where sites keep it, and a stand-in is passed over', async t => {
  const read = async files => JSON.parse(await readFile(join(await site(t, files).then(async root => { await installSite(root); return root; }), 'content-tools.config.json'), 'utf8')).siteUrl;
  assert.equal(await read({ 'site.config.mjs': "export const url = 'https://www.mysite.org/';\n" }), 'https://www.mysite.org');
  assert.equal(await read({ 'site.config.mjs': "export const name = 'Village Hall https://village-hall.net/';\n" }), 'https://village-hall.net', 'an address in the name is used when nothing is called url');
  assert.equal(await read({ 'src/_data/site.js': "const url = process.env.SITE_URL || 'https://village-hall.net';\nexport default { name: 'x', url };\n" }), 'https://village-hall.net');
  assert.equal(await read({ 'package.json': JSON.stringify({ name: 'demo-site', homepage: 'https://demo.acme.net/docs' }) }), 'https://demo.acme.net');
  assert.equal(await read({ 'site.config.mjs': "export const url = 'http://localhost:8080';\n" }), 'https://example.test', 'localhost is not the published address, so the stand-in is used');
  const found = await site(t, { 'site.config.mjs': "export const url = 'https://www.mysite.org';\n" });
  assert.deepEqual((await installSite(found)).notes, [], 'no note when the address was found');
});

test('a plain install sets up Products and Members, and asking later adds a tool to a plugin file this command wrote', async t => {
  const plain = await site(t);
  await installSite(plain, { landing: false, siteUrl: 'https://shop.example.net' });
  assert.ok(existsSync(join(plain, 'src/products/products.11tydata.js')) && existsSync(join(plain, 'src/members/members.11tydata.js')));
  assert.ok(existsSync(join(plain, 'src/_data/taxonomy.json')) && existsSync(join(plain, 'src/_data/memberLevels.json')), 'the choices the forms need are there');
  assert.match(await readFile(join(plain, 'tools/editorial/plugin.mjs'), 'utf8'), /\['news', 'events', 'blog', 'products', 'members'\]/);

  const root = await site(t), three = ['news', 'events', 'blog'], four = [...three, 'products'];
  await installSite(root, { collections: three, landing: false, siteUrl: 'https://shop.example.net' });
  assert.equal(existsSync(join(root, 'src/products/products.11tydata.js')), false, 'a site that asked for three has no Products');
  const dry = await installSite(root, { collections: four, landing: false, dryRun: true });
  assert.ok(dry.created.includes('src/products/products.11tydata.js'));
  assert.equal(dry.changed[0].path, 'tools/editorial/plugin.mjs');

  const plan = await installSite(root, { collections: four, landing: false });
  assert.equal(plan.notes.length, 0);
  assert.match(await readFile(join(root, 'tools/editorial/plugin.mjs'), 'utf8'), /\['news', 'events', 'blog', 'products'\]/);
  assert.match(await readFile(join(root, 'src/products/products.11tydata.js'), 'utf8'), /productData/);
  const again = await installSite(root, { collections: four, landing: false, dryRun: true });
  assert.deepEqual([again.created, again.changed], [[], []], 'asking again changes nothing');

  const landing = await installSite(await site(t), { collections: ['products'], siteUrl: 'https://shop.example.net' });
  assert.ok(landing.created.includes('src/products/index.njk'));
});

test('Events get an upcoming page, and the archive is the package\'s own', async t => {
  const root = await site(t);
  await installSite(root, { collections: ['events'], siteUrl: 'https://shop.example.net' });
  assert.match(await readFile(join(root, 'src/events/index.njk'), 'utf8'), /events-listing\.njk[\s\S]*eventsView: upcoming[\s\S]*permalink: \/events\/\n/);
  assert.ok(!existsSync(join(root, 'src/events/archive.njk')), 'no archive file: the package makes that page');
});

test('a plugin file written some other way is left alone, and the note says so', async t => {
  const root = await site(t, { 'tools/editorial/plugin.mjs': 'export default () => {};\n' });
  const plan = await installSite(root, { collections: ['products'], landing: false, siteUrl: 'https://shop.example.net' });
  assert.ok(plan.notes.some(note => /not written by this command/.test(note)));
});

test('a plugin file from before the package served its templates gets the frontend plugin, once, and other files are left to a note', () => {
  const old = "import { contentPlugin, loadConfigs } from '11ty-content-tools/eleventy';\nconst settings = await loadConfigs(root, ['news']);\nexport default function editorial(config, site = {}) {\n  contentPlugin(config, { settings, preview: false, sitemap: false });\n}\n";
  const done = addFrontendToPlugin(old);
  assert.equal(done.done, 'edited');
  assert.match(done.text, /^import \{ frontendPlugin \} from '11ty-content-tools\/frontend';$/m);
  assert.match(done.text, /^  frontendPlugin\(config, \{ settings \}\);$/m);
  assert.equal(addFrontendToPlugin(done.text).done, 'kept');
  assert.equal(addFrontendToPlugin(done.text).text, done.text);
  assert.deepEqual(addFrontendToPlugin('export default () => {};\n'), { text: 'export default () => {};\n', done: 'manual' });
});

test('a collection the site already makes is left out, with the file said, and a comment about it does not count', async t => {
  const root = await site(t, {
    'tools/catalogue/plugin.mjs': "export default function (config) {\n  config.addCollection('products', () => []);\n}\n",
    'tools/notes.mjs': "// config.addCollection('members', () => []);\n"
  });
  const plan = await installSite(root, { siteUrl: 'https://shop.example.net' });
  assert.ok(!existsSync(join(root, 'src/products/products.11tydata.js')), 'Products is not set up');
  assert.ok(existsSync(join(root, 'src/members/members.11tydata.js')), 'a commented line is not a collection');
  assert.match(await readFile(join(root, 'tools/editorial/plugin.mjs'), 'utf8'), /\['news', 'events', 'blog', 'members'\]/);
  assert.ok(plan.notes.some(note => /^Products was not set up: tools\/catalogue\/plugin\.mjs already makes a collection called products/.test(note)));
  const only = await installSite(await site(t, { 'tools/c.mjs': "config.addCollection(\"products\", f);\n" }), { collections: ['products'], siteUrl: 'https://shop.example.net' });
  assert.deepEqual(only.created, []);
  assert.equal(only.notes.length, 1);
});

test('a site on the SCMS engine gets the plugin as an option of scms(), whatever options it has, and once', () => {
  const edit = body => addPluginToConfig(`import { scms } from '11ty-scms-engine';\n${body}\n`);
  assert.equal(edit('export default scms();').text.includes('export default scms({ plugins: [editorial] });'), true);
  assert.match(edit('export default scms({});').text, /export default scms\(\{ plugins: \[editorial\] \}\);/);
  assert.match(edit("export default scms({ theme: 'x' });").text, /scms\(\{ plugins: \[editorial\], theme: 'x' \}\)/);
  assert.match(edit('export default scms({ plugins: [a, b] });').text, /plugins: \[a, b, editorial\]/);
  assert.match(edit('export default scms({ plugins: [] });').text, /plugins: \[editorial\]/);
  for (const text of [edit('export default scms({ plugins: [a, b] });').text, edit('export default scms();').text]) {
    assert.match(text, /^import editorial from '\.\/tools\/editorial\/plugin\.mjs';$/m);
    assert.deepEqual(addPluginToConfig(text), { text, done: 'kept' });
    assert.doesNotThrow(() => parse(text, { ecmaVersion: 'latest', sourceType: 'module' }));
  }
  for (const body of ['export default scms(options);', 'export default scms(a, b);', 'export default other();']) assert.equal(edit(body).done, 'manual', body);
});

const layoutFile = '<!doctype html>\n<html>\n<head>\n  <title>Site</title>\n</head>\n<body>{{ content | safe }}</body>\n</html>\n';

test('the feed links go on a line of their own before the head ends, once, and a layout with no single head is not guessed at', () => {
  const edited = addFeedLinksToLayout(layoutFile);
  assert.equal(edited.done, 'edited');
  assert.equal(edited.text, layoutFile.replace('</head>', `  ${feedLinksSnippet}\n</head>`));
  assert.deepEqual(addFeedLinksToLayout(edited.text), { text: edited.text, done: 'kept' });
  assert.match(addFeedLinksToLayout('<head><title>x</title></head>{{ content }}').text, /^<head><title>x<\/title>\{% for feed in contentTools\.feeds %\}.*\{% endfor %\}<\/head>/);
  assert.equal(addFeedLinksToLayout('<body>{{ content }}</body>').done, 'manual');
  assert.equal(addFeedLinksToLayout('<head></head>{% include "x" %}<head></head>').done, 'manual');
});

test('the sitemap merge is turned on in a plugin file this command wrote, and not in one it did not', () => {
  const file = "export default function editorial(config) {\n  contentPlugin(config, { settings, preview: false, sitemap: false });\n}\n";
  const edited = addSitemapMergeToPlugin(file);
  assert.equal(edited.done, 'edited');
  assert.match(edited.text, /sitemap: 'merge' \}\);/);
  assert.deepEqual(addSitemapMergeToPlugin(edited.text), { text: edited.text, done: 'kept' });
  assert.equal(addSitemapMergeToPlugin(file.replace('sitemap: false', 'sitemap: true')).done, 'manual');
  assert.equal(addSitemapMergeToPlugin('export default () => {};\n').done, 'manual');
});

test('a follow-up the command can do is offered, and add does it, once, in the file where it belongs', async t => {
  const own = "export default class {}\n";
  const root = await site(t, { 'src/_includes/layouts/base.njk': layoutFile, 'src/sitemap.11ty.js': own });
  await installSite(root, { siteUrl: 'https://demo.example.org' });
  const open = await installSite(root, { siteUrl: 'https://demo.example.org' });
  assert.deepEqual(open.offers.map(item => item.id), ['feed-links', 'sitemap']);
  const [feed, sitemap] = open.offers;
  assert.equal(feed.path, 'src/_includes/layouts/base.njk');
  assert.equal(sitemap.path, 'tools/editorial/plugin.mjs');
  assert.ok(open.advice.includes(feed.advice) && open.advice.includes(sitemap.advice), 'the advice is still there for a caller that does not know offers');
  assert.match(feed.text, /src\/_includes\/layouts\/base\.njk has no links to them/);
  assert.match(sitemap.text, /src\/sitemap\.11ty\.js itself is not changed/);
  assert.equal(feed.button, 'Add feed links');
  const dry = await installSite(root, { add: ['feed-links', 'sitemap'], dryRun: true, siteUrl: 'https://demo.example.org' });
  assert.deepEqual(dry.changed.map(item => item.path).sort(), ['src/_includes/layouts/base.njk', 'tools/editorial/plugin.mjs']);
  assert.equal(await readFile(join(root, 'src/_includes/layouts/base.njk'), 'utf8'), layoutFile, 'a dry run writes nothing');

  const done = await installSite(root, { add: ['feed-links', 'sitemap'], siteUrl: 'https://demo.example.org' });
  assert.deepEqual(done.changed.map(item => item.path).sort(), ['src/_includes/layouts/base.njk', 'tools/editorial/plugin.mjs']);
  assert.deepEqual(done.offers, []);
  assert.deepEqual(done.advice, []);
  assert.ok(done.changed.every(item => item.what.length > 20));
  assert.match(await readFile(join(root, 'src/_includes/layouts/base.njk'), 'utf8'), /^  \{% for feed in contentTools\.feeds %\}/m);
  assert.match(await readFile(join(root, 'tools/editorial/plugin.mjs'), 'utf8'), /sitemap: 'merge'/);
  assert.equal(await readFile(join(root, 'src/sitemap.11ty.js'), 'utf8'), own, 'the site\'s own sitemap is not edited');

  const again = await installSite(root, { add: ['feed-links', 'sitemap'], siteUrl: 'https://demo.example.org' });
  assert.deepEqual([again.changed, again.offers, again.advice, again.notes], [[], [], [], []]);
});

test('add says why when it can not do a follow-up, and an id it does not know is refused', async t => {
  const root = await site(t, { 'src/_includes/layouts/base.njk': '<html><body>{{ content | safe }}</body></html>\n', 'src/sitemap.11ty.js': 'export default class {}\n' });
  await installSite(root, { siteUrl: 'https://demo.example.org' });
  await writeFile(join(root, 'tools/editorial/plugin.mjs'), 'export default function (config) { /* mine */ }\n');
  const plan = await installSite(root, { add: ['feed-links', 'sitemap'], siteUrl: 'https://demo.example.org' });
  assert.deepEqual(plan.offers, [], 'with no head and a plugin file of its own there is nothing the command can do');
  assert.deepEqual(plan.changed, []);
  assert.ok(plan.notes.some(note => /^The feed links were not added: src\/_includes\/layouts\/base\.njk was not found, or its head could not be found in it/.test(note)));
  assert.ok(plan.notes.some(note => /^The sitemap merge was not turned on: tools\/editorial\/plugin\.mjs was not written by this command/.test(note)));
  await assert.rejects(installSite(root, { add: ['robots'] }), /Choose feed-links or sitemap\. robots is not something this command adds\./);
});

test('a new install with add does the follow-ups in the same run, and reports a file it made only as made', async t => {
  const root = await site(t, { 'src/_includes/layouts/base.njk': layoutFile, 'src/sitemap.11ty.js': 'export default class {}\n' });
  const plan = await installSite(root, { add: ['feed-links', 'sitemap'], siteUrl: 'https://demo.example.org' });
  assert.ok(plan.created.includes('tools/editorial/plugin.mjs'));
  assert.ok(!plan.changed.some(item => item.path === 'tools/editorial/plugin.mjs'), 'made and changed in one run is reported as made');
  assert.ok(plan.changed.some(item => item.path === 'src/_includes/layouts/base.njk'));
  assert.match(await readFile(join(root, 'tools/editorial/plugin.mjs'), 'utf8'), /sitemap: 'merge'/);
});
