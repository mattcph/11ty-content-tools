import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { repo } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { saveRecord } from '../src/core/records.mjs';
import { installSite } from '../src/install.mjs';
import { ejectFrontend, updateFrontend, resolveNames, packageFiles } from '../src/frontend.mjs';

const config = `import filters from './tools/filters.mjs';
const plugins = [filters];
export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy({ 'src/assets': 'assets' });
  for (const plugin of plugins) plugin(eleventyConfig, {});
  return { dir: { input: 'src', output: 'dist' }, templateFormats: ['md', 'njk', '11ty.js'], markdownTemplateEngine: false };
}
`;
async function site(t, { landing = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'content-tools-serve-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'node_modules/@11ty'), { recursive: true });
  await symlink(repo, join(root, 'node_modules/11ty-content-tools'), 'dir');
  await symlink(join(repo, 'node_modules/@11ty/eleventy'), join(root, 'node_modules/@11ty/eleventy'), 'dir');
  await mkdir(join(root, 'src/_includes/layouts'), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'demo', type: 'module', devDependencies: { '11ty-content-tools': 'file:x' } }));
  await writeFile(join(root, 'eleventy.config.js'), config);
  await mkdir(join(root, 'tools'), { recursive: true });
  await writeFile(join(root, 'tools/filters.mjs'), 'export default () => {};\n');
  await writeFile(join(root, 'src/_includes/layouts/base.njk'), '<html><body><header>SITE HEADER</header>{{ content | safe }}</body></html>\n');
  await installSite(root, { collections: ['news', 'events'], siteUrl: 'https://demo.example.org', landing });
  await saveRecord(await loadConfig(root, 'news'), { data: { title: 'Hello', slug: 'hello', date: '2026-01-01T10:00', timezone: 'Europe/Copenhagen', draft: false, introduction: 'A first item.' }, body: 'Body text.', images: [] });
  return root;
}
const build = root => {
  const result = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
};
const sha = text => createHash('sha256').update(text).digest('hex');
const copies = root => join(root, 'src/_includes/content-tools');
const manifest = async root => JSON.parse(await readFile(join(copies(root), '.package-copies.json'), 'utf8')).files;

test('a new install copies only the page file, and the package serves the templates and the styles', async t => {
  const root = await site(t);
  assert.deepEqual((await readdir(copies(root))).sort(), ['page.njk']);
  assert.ok(!existsSync(join(root, 'src/assets/content-tools')));
  build(root);
  const list = await readFile(join(root, 'dist/news/index.html'), 'utf8');
  assert.match(list, /SITE HEADER/, 'inside the site layout');
  assert.match(list, /class="ct-card /);
  assert.match(list, /Read more/);
  assert.match(await readFile(join(root, 'dist/news/hello/index.html'), 'utf8'), /ct-prose/);
  assert.match(await readFile(join(root, 'dist/assets/content-tools/content.css'), 'utf8'), /--_accent: var\(--ct-accent, var\(--accent/);
  assert.ok(existsSync(join(root, 'dist/events/archive/index.html')));
});

test('a file ejected into the site is used in place of the package file, and only that one', async t => {
  const root = await site(t);
  const plan = await ejectFrontend(root, ['card']);
  assert.deepEqual(plan.created, ['src/_includes/content-tools/card.njk']);
  await writeFile(join(copies(root), 'card.njk'), '<article class="mine">MY CARD {{ item.data.title }}</article>\n');
  await writeFile(join(root, 'src/assets/content-tools-note.txt'), 'x');
  build(root);
  assert.match(await readFile(join(root, 'dist/news/index.html'), 'utf8'), /MY CARD Hello/);
  assert.match(await readFile(join(root, 'dist/news/hello/index.html'), 'utf8'), /ct-prose/, 'the other templates are still the package\'s');
  const again = await ejectFrontend(root, ['card']);
  assert.deepEqual(again.created, [], 'a file the site has is never replaced');
  assert.equal(await readFile(join(copies(root), 'card.njk'), 'utf8'), '<article class="mine">MY CARD {{ item.data.title }}</article>\n');
});

test('a stylesheet ejected into the site is served in place of the package one', async t => {
  const root = await site(t);
  await ejectFrontend(root, ['css']);
  await writeFile(join(root, 'src/assets/content-tools/content.css'), '/* mine */\n');
  build(root);
  assert.equal(await readFile(join(root, 'dist/assets/content-tools/content.css'), 'utf8'), '/* mine */\n');
});

test('names are tools or files, and a name that is neither is refused with the choices', async t => {
  const files = await packageFiles();
  assert.deepEqual(resolveNames(['events'], files).sort(), ['templates/event.njk', 'templates/events-listing.njk']);
  assert.deepEqual(resolveNames(['content.css', 'card.njk'], files).sort(), ['assets/content.css', 'templates/card.njk']);
  assert.throws(() => resolveNames(['nothing'], files), /nothing is not a file or a tool.*events/);
  const root = await site(t);
  await assert.rejects(ejectFrontend(root, []), /Say what to copy/);
  const dry = await ejectFrontend(root, ['members'], { dryRun: true });
  assert.equal(dry.created.length, 3);
  assert.ok(!existsSync(join(copies(root), 'member.njk')), 'a dry run writes nothing');
  const all = await ejectFrontend(root, [], { all: true });
  assert.ok(all.created.includes('src/assets/content-tools/content.css') && all.created.includes('src/_includes/content-tools/event.njk'));
  assert.ok(!all.created.includes('src/_includes/content-tools/page.njk'), 'the site\'s page file is its own');
});

test('update tells a copy that was not changed from one that was, and touches nothing without --apply', async t => {
  const root = await site(t);
  await ejectFrontend(root, ['card', 'css', 'hero', 'gallery']);
  const at = name => join(copies(root), name), packaged = name => readFile(join(repo, 'frontend/templates', name), 'utf8');
  const files = await manifest(root), old = 'OLD VERSION\n';
  assert.equal(Object.keys(files).length, 4);
  // card.njk: not changed by the site, and the package has moved on since.
  await writeFile(at('card.njk'), old); files['templates/card.njk'] = sha(old);
  // hero.njk: changed by the site, and the package has moved on since.
  await writeFile(at('hero.njk'), 'MY HERO\n'); files['templates/hero.njk'] = sha(old);
  // gallery.njk: changed by the site; the package is as it was when copied.
  await writeFile(at('gallery.njk'), 'MY GALLERY\n');
  const save = () => writeFile(join(copies(root), '.package-copies.json'), JSON.stringify({ files }));
  await save();

  const report = await updateFrontend(root);
  assert.deepEqual(report.available, ['src/_includes/content-tools/card.njk']);
  assert.deepEqual(report.yours, ['src/_includes/content-tools/gallery.njk']);
  assert.deepEqual(report.conflicts, [{ path: 'src/_includes/content-tools/hero.njk', reason: 'you changed it and the package did too' }]);
  assert.ok(report.current.includes('src/assets/content-tools/content.css'));
  assert.equal(await readFile(at('card.njk'), 'utf8'), old, 'nothing is written without --apply');

  const applied = await updateFrontend(root, { apply: true });
  assert.deepEqual(applied.updated, ['src/_includes/content-tools/card.njk']);
  assert.equal(await readFile(at('card.njk'), 'utf8'), await packaged('card.njk'));
  assert.equal(await readFile(at('hero.njk'), 'utf8'), 'MY HERO\n', 'a changed copy is left alone');
  assert.equal((await manifest(root))['templates/card.njk'], sha(await packaged('card.njk')));
  assert.deepEqual((await updateFrontend(root)).available, [], 'the same update is not offered twice');

  const beside = await updateFrontend(root, { apply: true, writeNew: true });
  assert.deepEqual(beside.written, ['src/_includes/content-tools/hero.njk.package']);
  assert.equal(await readFile(at('hero.njk.package'), 'utf8'), await packaged('hero.njk'));
  assert.equal(await readFile(at('hero.njk'), 'utf8'), 'MY HERO\n');

  const forced = await updateFrontend(root, { apply: true, force: true });
  assert.equal(await readFile(at('hero.njk.orig'), 'utf8'), 'MY HERO\n', 'the changed copy is kept');
  assert.equal(await readFile(at('hero.njk'), 'utf8'), await packaged('hero.njk'));
  assert.ok(forced.updated.includes('src/_includes/content-tools/hero.njk'));
});

test('a copy with no record of where it came from is reported, not replaced, and the page file is never updated', async t => {
  const root = await site(t);
  await ejectFrontend(root, ['gallery']);
  await writeFile(join(copies(root), 'gallery.njk'), 'MY GALLERY\n');
  await rm(join(copies(root), '.package-copies.json'));
  const page = await readFile(join(copies(root), 'page.njk'), 'utf8');
  const report = await updateFrontend(root, { apply: true });
  assert.deepEqual(report.conflicts, [{ path: 'src/_includes/content-tools/gallery.njk', reason: 'no record of the version it was copied from' }]);
  assert.equal(await readFile(join(copies(root), 'gallery.njk'), 'utf8'), 'MY GALLERY\n');
  assert.equal(await readFile(join(copies(root), 'page.njk'), 'utf8'), page);
});

test('the command line ejects by name and reports updates as JSON', async t => {
  const root = await site(t);
  const run = args => spawnSync(process.execPath, [join(repo, 'bin/content-tools.mjs'), ...args, '--site', root, '--json'], { encoding: 'utf8' });
  const ejected = run(['eject', 'css', 'hero']);
  assert.equal(ejected.status, 0, ejected.stderr);
  assert.deepEqual(JSON.parse(ejected.stdout).created.sort(), ['src/_includes/content-tools/hero.njk', 'src/assets/content-tools/content.css']);
  const dry = run(['eject', 'cards', '--dry-run']);
  assert.equal(JSON.parse(dry.stdout).created.length, 4);
  assert.ok(!existsSync(join(copies(root), 'card.njk')));
  const update = JSON.parse(run(['update']).stdout);
  assert.equal(update.apply, false);
  assert.equal(update.current.length, 2);
  assert.notEqual(run(['eject']).status, 0, 'a name or --all is needed');
});

test('a card shows its entry\'s main image, and a card without one has no empty picture', async t => {
  const root = await site(t);
  const data = (await readFile(join(repo, 'samples/image-1.png'))).toString('base64');
  await saveRecord(await loadConfig(root, 'news'), { data: { title: 'With picture', slug: 'with-picture', date: '2026-01-02T10:00', timezone: 'Europe/Copenhagen', draft: false, introduction: 'Has an image.' }, body: 'Body.',
    images: [{ source: 'new', clientId: 'a', name: 'a.png', data, alt: 'A graphic', caption: '', credit: '' }], heroImage: 'a' });
  build(root);
  const list = await readFile(join(root, 'dist/news/index.html'), 'utf8');
  const card = title => list.match(new RegExp(`<article class="ct-card[^>]*>(?:(?!</article>).)*>${title}</a></h2>(?:(?!</article>).)*</article>`, 's'))?.[0] ?? '';
  assert.match(card('With picture'), /<a class="ct-card-media"[^>]*><img src="[^"]+-card\.webp"/);
  assert.doesNotMatch(card('Hello'), /ct-card-media/);
});

test('an install without landing pages only links back from the archive once Events exists', async t => {
  const root = await site(t, { landing: false });
  const archive = () => readFile(join(root, 'dist/events/archive/index.html'), 'utf8');
  build(root);
  assert.doesNotMatch(await archive(), /href="\/events\/"/);
  await installSite(root, { collections: ['events'], siteUrl: 'https://demo.example.org' });
  build(root);
  assert.match(await archive(), /href="\/events\/">Upcoming/);
});

test('the events archive is made by the package, follows the Events page, and gives way to a page the site wrote itself', async t => {
  const root = await site(t);
  const events = await loadConfig(root, 'events');
  await saveRecord(events, { data: { title: 'Long ago', slug: 'long-ago', date: '2020-01-01T10:00', timezone: 'UTC', starts: '2020-02-01T10:00', ends: '2020-02-01T12:00', draft: false, introduction: 'Past.', location: 'Here' }, body: 'Body.', images: [] });
  await saveRecord(events, { data: { title: 'Far ahead', slug: 'far-ahead', date: '2020-01-02T10:00', timezone: 'UTC', starts: '2099-02-01T10:00', ends: '2099-02-01T12:00', draft: false, introduction: 'Future.', location: 'There' }, body: 'Body.', images: [] });
  build(root);
  const upcoming = await readFile(join(root, 'dist/events/index.html'), 'utf8'), archive = await readFile(join(root, 'dist/events/archive/index.html'), 'utf8');
  assert.match(upcoming, /Far ahead/); assert.doesNotMatch(upcoming, /Long ago/);
  assert.match(archive, /Long ago/); assert.doesNotMatch(archive, /Far ahead/);
  assert.match(archive, /<title>[^<]*Events archive|SITE HEADER/);
  assert.match(archive, /href="\/events\/archive\/" aria-current="page"/);

  // The Events page moves: the archive moves with it.
  const config = JSON.parse(await readFile(join(root, 'content-tools.config.json'), 'utf8'));
  config.collections = { ...config.collections, events: { ...config.collections?.events, landingUrl: '/whats-on/' } };
  await writeFile(join(root, 'content-tools.config.json'), JSON.stringify(config));
  await rm(join(root, 'src/events/index.njk'));
  await writeFile(join(root, 'src/whats-on.njk'), '---\nlayout: content-tools/events-listing.njk\ntitle: What is on\ncontentType: listing\neleventyExcludeFromCollections: true\neventsView: upcoming\npermalink: /whats-on/\n---\n');
  await rm(join(root, 'dist'), { recursive: true });
  build(root);
  assert.ok(existsSync(join(root, 'dist/whats-on/archive/index.html')));

  // A site with an archive page of its own keeps it, and nothing is made twice.
  await writeFile(join(root, 'src/past.njk'), '---\nlayout: content-tools/events-listing.njk\ntitle: Past events\ncontentType: listing\neleventyExcludeFromCollections: true\neventsView: archive\npermalink: /whats-on/archive/\n---\n');
  await rm(join(root, 'dist'), { recursive: true });
  build(root);
  assert.match(await readFile(join(root, 'dist/whats-on/archive/index.html'), 'utf8'), /Past events/);
});

test('every entry page has a description: its own, else the short description or introduction, else one made from the entry', async t => {
  const root = await site(t);
  await installSite(root, { collections: ['news', 'events', 'products', 'members'], siteUrl: 'https://demo.example.org' });
  await writeFile(join(root, 'src/_includes/layouts/base.njk'), '<html><head><meta name="description" content="{{ description | escape }}"></head><body>{{ content | safe }}</body></html>\n');
  await writeFile(join(root, 'src/_data/manufacturers.json'), '{"acme":{"name":"Acme"}}\n');
  const product = (slug, extra = '') => writeFile(join(root, `src/products/${slug}.md`), `---\nid: ${slug}\nslug: ${slug}\ntitle: Product ${slug}\nmanufacturer: acme\nproductType: product\nstatus: current\nimage: /assets/x.webp\nimageAlt: x\ncardImage: /assets/x.webp\n${extra}---\nLong text.\n`);
  await product('short', 'shortDescription: A short text.\n');
  await product('own', 'shortDescription: A short text.\ndescription: Written by hand.\n');
  const member = (slug, extra = '') => writeFile(join(root, `src/members/${slug}.md`), `---\ntitle: Member ${slug}\nslug: ${slug}\nlevel: sustaining\ndraft: false\ncontentType: member\nid: m-${slug}\nimages: []\nheroImage: ''\n${extra}---\n`);
  await member('with', 'shortDescription: About this member.\n');
  await member('without');
  await writeFile(join(root, 'src/news/notes.md'), '---\ntitle: Notes\nslug: notes\ndate: 2026-01-01T10:00:00+00:00\ntimezone: UTC\ndraft: false\ncontentType: basic-news\nintroduction: Plain introduction.\nid: n-1\nimages: []\nheroImage: ""\n---\nBody.\n');
  build(root);
  const described = async path => /<meta name="description" content="([^"]*)"/.exec(await readFile(join(root, 'dist', path, 'index.html'), 'utf8'))?.[1];
  assert.equal(await described('products/short'), 'A short text.');
  assert.equal(await described('products/own'), 'Written by hand.', 'a description that is written is kept');
  assert.equal(await described('members/with'), 'About this member.');
  assert.equal(await described('members/without'), 'Member without, Sustaining');
  assert.equal(await described('news/notes'), 'Plain introduction.');
});
