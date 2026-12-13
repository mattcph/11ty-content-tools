import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fixture, payload, repo } from './helpers.mjs';
import { saveRecord } from '../src/core/records.mjs';
import { mergeSitemap } from '../src/eleventy.mjs';
import { listPageUrls } from '../src/core/list-pages.mjs';

const own = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://site.test/</loc></url><url><loc>https://site.test/about/</loc></url></urlset>';

test('a sitemap the site made keeps its lines, gains the entries it does not list, and gains each once', () => {
  const entries = [{ url: 'https://site.test/about/' }, { url: 'https://site.test/news/story/', lastmod: '2026-01-02T10:00:00.000Z' }, { url: 'https://site.test/a&b/' }];
  const merged = mergeSitemap(own, entries);
  assert.ok(merged.startsWith(own.slice(0, own.indexOf('</urlset>'))), 'the site\'s own text is first and unchanged');
  assert.equal([...merged.matchAll(/<loc>/g)].length, 4);
  assert.match(merged, /<url><loc>https:\/\/site\.test\/news\/story\/<\/loc><lastmod>2026-01-02T10:00:00\.000Z<\/lastmod><\/url>/);
  assert.match(merged, /<loc>https:\/\/site\.test\/a&amp;b\/<\/loc>/);
  assert.equal(mergeSitemap(merged, entries), merged, 'merging again adds nothing');
  const escaped = own.replace('/about/', '/a&amp;b/');
  assert.equal([...mergeSitemap(escaped, entries).matchAll(/a&amp;b/g)].length, 1, 'an address the site wrote escaped counts as listed');
});

test('a sitemap that lists nothing, or is not a sitemap, is left as it is', () => {
  const entries = [{ url: 'https://site.test/news/story/' }];
  const empty = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>';
  assert.equal(mergeSitemap(empty, entries), empty, 'a site that publishes none (a staging build) gets none');
  assert.equal(mergeSitemap('<html></html>', entries), '<html></html>');
  assert.equal(mergeSitemap(own, []), own);
});

test('with sitemap: merge a build keeps the site\'s own sitemap and adds the pages of the tools it left out', async t => {
  const { root, settings } = await fixture(t);
  await saveRecord(settings, payload());
  await mkdir(join(root, 'src/news'), { recursive: true });
  await writeFile(join(root, 'src/news/story.md'), '---\ntitle: Test news\npermalink: /news/story/\n---\nTest news.');
  const noindex = payload(); noindex.data.slug = 'hidden'; noindex.data.noindex = true; await saveRecord(settings, noindex);
  const later = payload(); later.data.slug = 'scheduled'; later.data.date = '2099-01-01T10:00Z'; await saveRecord(settings, later);
  // The site's own sitemap, written in its own way: it lists the home page and an About page, and no tool's page.
  await writeFile(join(root, 'src/sitemap.11ty.js'), `export default class {
  data() { return { permalink: '/sitemap.xml', eleventyExcludeFromCollections: true }; }
  render() { return '${own}'; }
}\n`);
  const build = (mode, preview = '') => {
    const config = `import {eventsPlugin,loadConfig} from '11ty-content-tools/eleventy';const settings=await loadConfig(process.cwd());export default function(c){c.addPlugin(eventsPlugin,{settings,sitemap:${mode},preview:${preview === '1'}});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false};}`;
    return writeFile(join(root, 'merge.config.mjs'), config).then(() => {
      const p = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs'), '--config=merge.config.mjs'], { cwd: root, encoding: 'utf8' });
      assert.equal(p.status, 0, p.stdout + p.stderr);
      return readFile(join(root, 'dist/sitemap.xml'), 'utf8');
    });
  };
  const off = await build(false);
  assert.equal(off, own, 'without the merge the site\'s sitemap is exactly what it wrote');
  const merged = await build("'merge'");
  assert.ok(merged.startsWith(own.slice(0, own.indexOf('</urlset>'))));
  assert.match(merged, /<loc>https:\/\/events\.example\.test\/events\/test-event\/<\/loc>/);
  assert.match(merged, /<loc>https:\/\/events\.example\.test\/events\/<\/loc>/, 'the page that lists the events');
  assert.doesNotMatch(merged, /\/news\/story\//, 'a page of the site\'s own, which its sitemap chose not to list, is not a page of the tools');
  assert.match(merged, /<loc>https:\/\/site\.test\/about\/<\/loc>/, 'the site\'s own entries stay');
  assert.doesNotMatch(merged, /hidden|scheduled|feed\.xml/, 'noindex, scheduled and feed addresses stay out');
  assert.equal(await build("'merge'"), merged, 'building again gives the same sitemap');
  assert.equal([...(await build("'merge'", '1')).matchAll(/<loc>/g)].length, 2, 'a draft preview adds nothing');
});

test('an address that is left out is taken out of the site\'s sitemap, and every other line of the site\'s is kept', () => {
  const site = '<?xml version="1.0"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://site.test/</loc></url>\n  <url><loc>https://site.test/news/hidden/</loc><lastmod>2026-01-01</lastmod></url>\n  <url>\n    <loc>https://site.test/blog/a&amp;b/</loc>\n  </url>\n  <url><loc>https://site.test/about/</loc></url>\n</urlset>\n';
  const merged = mergeSitemap(site, [{ url: 'https://site.test/news/' }], ['https://site.test/news/hidden/', 'https://site.test/blog/a&b/', 'https://site.test/not-listed/']);
  assert.deepEqual([...merged.matchAll(/<loc>([^<]*)<\/loc>/g)].map(match => match[1]), ['https://site.test/', 'https://site.test/about/', 'https://site.test/news/']);
  assert.ok(merged.includes('<url><loc>https://site.test/about/</loc></url>'), 'a line that stays is byte for byte as it was');
  assert.doesNotMatch(merged, /hidden|a&amp;b/);
  assert.equal(mergeSitemap(site, [], []), site, 'nothing to add and nothing to take out changes nothing');
  const empty = '<urlset></urlset>';
  assert.equal(mergeSitemap(empty, [{ url: 'https://site.test/news/' }], ['https://site.test/x/']), empty);
});

async function listSite(t, files) {
  const { root } = await fixture(t);
  for (const [path, text] of Object.entries(files)) { await mkdir(join(root, path, '..'), { recursive: true }); await writeFile(join(root, path), text); }
  return root;
}

test('the pages that list a tool are found by their collectionKey, at the first page of the list, and a page that is not public is not listed', async t => {
  const page = (key, more) => `---\nlayout: content-tools/listing.njk\ncollectionKey: ${key}\n${more}---\n`;
  const root = await listSite(t, {
    'src/news/index.njk': page('news', 'pagination:\n  data: collections.news\n  size: 12\n  alias: entries\npermalink: /news/{% if pagination.pageNumber > 0 %}page/{{ pagination.pageNumber + 1 }}/{% endif %}\n'),
    'src/pages/blog.md': page('blog', 'permalink: /articles/\n'),
    'src/pages/events/index.njk': page('events', 'permalink: /events/\neventsView: upcoming\n'),
    'src/pages/events/archive.njk': page('events', 'permalink: /events/past/\neventsView: archive\n'),
    'src/members/index.njk': page('members', 'permalink: /members/\nsitemap: false\n'),
    'src/products/index.njk': page('products', 'permalink: /products/\nnoindex: true\n'),
    'src/pages/elsewhere.njk': page('widgets', 'permalink: /widgets/\n'),
    'src/pages/draft.njk': page('news', 'permalink: /news-draft/\ndraft: true\n'),
    'src/pages/sample.njk': page('news', 'permalink: /news-sample/\ncontentStatus: placeholder\n'),
    'src/pages/computed.njk': page('blog', 'eleventyComputed:\n  permalink: "{{ x }}"\n'),
    'src/pages/relative.njk': page('blog', 'permalink: blog/relative/\n'),
    'src/pages/shop.njk': '---\ncontentType: listing\npermalink: /shop/\n---\n',
    'src/pages/data.njk': '---\ntitle: not a list\n---\ncollectionKey: news in the body\n',
    'src/_includes/layouts/skipped.njk': page('news', 'permalink: /in-includes/\n')
  });
  const types = ['news', 'blog', 'events', 'members', 'products'].map(collection => ({ collection, root, source: 'src' }));
  const urls = listPageUrls(types, { baseUrl: 'https://site.test' }).sort();
  assert.deepEqual(urls, ['https://site.test/articles/', 'https://site.test/events/', 'https://site.test/events/past/', 'https://site.test/news/', 'https://site.test/shop/'], 'a page that says contentType: listing is a list page whether or not it has a collectionKey');
  assert.equal(listPageUrls(types, { baseUrl: 'https://site.test', extra: [() => ''] }).length, 5, 'a page with no address adds nothing');
  assert.ok(listPageUrls(types, { baseUrl: 'https://site.test', extra: [() => '/events/archive/'] }).includes('https://site.test/events/archive/'));
  assert.deepEqual(listPageUrls([], { baseUrl: 'https://site.test' }), []);
  assert.deepEqual(listPageUrls(types, {}), [], 'with no site address there is nothing to make an address of');
  assert.deepEqual(listPageUrls([{ collection: 'news', root: join(root, 'missing'), source: 'src' }], { baseUrl: 'https://site.test' }), []);
});

test('with merge, every kind of content is listed once with its pages that list it, and what is marked noindex or sitemap: false is not', async t => {
  const { root, settings } = await fixture(t, { editorial: true, products: true, members: true });
  const { loadConfig } = await import('../src/core/config.mjs');
  await saveRecord(settings, payload());                                      // an event
  const old = payload(); old.data.slug = 'old-event'; old.data.starts = '2020-02-01T10:00'; old.data.ends = '2020-02-01T11:00'; old.data.date = '2020-01-01T10:00'; await saveRecord(settings, old);
  const entry = (title, slug, more = {}) => ({ data: { title, slug, draft: false, date: '2026-01-01T10:00', timezone: 'Europe/Copenhagen', introduction: 'Short introduction.', tags: 'audio', ...more }, body: 'Full **content**.', images: [] });
  await saveRecord(await loadConfig(root, 'news'), entry('News story', 'news-story'));
  await saveRecord(await loadConfig(root, 'news'), entry('News hidden', 'news-hidden', { noindex: true }));
  await saveRecord(await loadConfig(root, 'blog'), entry('Blog post', 'blog-post', { categories: 'Audio' }));
  await saveRecord(await loadConfig(root, 'blog'), entry('Blog later', 'blog-later', { date: '2099-01-01T10:00', categories: 'Audio' }));
  await mkdir(join(root, 'src/products'), { recursive: true }); await mkdir(join(root, 'src/members'), { recursive: true });
  const product = (slug, more = '') => `---\ndraft: false\ntitle: Product ${slug}\nslug: ${slug}\nmanufacturer: template-review\nproductType: template\nstatus: current\nshortDescription: Short product copy.\nimages: []\nheroImage: ''\n${more}---\n\nFull product description.\n`;
  await writeFile(join(root, 'src/products/widget.md'), product('widget'));
  await writeFile(join(root, 'src/products/unlisted.md'), product('unlisted', 'sitemap: false\n'));
  await writeFile(join(root, 'src/members/acme.md'), `---\ndraft: false\ntitle: Acme\nslug: acme\nlevel: full-a\nimages: []\nheroImage: ''\n---\n\nA long description, so the member has a page.\n\nMore.\n`);
  // The site's own sitemap, which lists what it knows about: it lists the hidden news and the unlisted product too, because it does not read these opt-outs.
  await writeFile(join(root, 'src/sitemap.11ty.js'), `const own = ['/', '/about/', '/news/news-hidden/', '/products/unlisted/', '/news/news-story/'];
export default class {
  data() { return { permalink: '/sitemap.xml', eleventyExcludeFromCollections: true }; }
  render() { return '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + own.map(path => '<url><loc>https://events.example.test' + path + '</loc></url>').join('') + '</urlset>'; }
}\n`);
  await writeFile(join(root, 'eleventy.config.mjs'), `import {contentPlugin,loadConfigs} from '11ty-content-tools/eleventy';import {frontendPlugin} from '11ty-content-tools/frontend';const settings=await loadConfigs(process.cwd(),['events','news','blog','products','members']);export default function(c){c.addPlugin(contentPlugin,{settings,sitemap:'merge'});c.addPlugin(frontendPlugin,{settings});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false};}`);
  const p = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs'), '--config=eleventy.config.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(p.status, 0, p.stdout + p.stderr);
  const urls = [...(await readFile(join(root, 'dist/sitemap.xml'), 'utf8')).matchAll(/<loc>([^<]*)<\/loc>/g)].map(match => match[1].replace('https://events.example.test', ''));
  assert.deepEqual(urls.slice(0, 2), ['/', '/about/'], 'the site\'s own lines keep their place');
  assert.deepEqual([...urls].sort(), ['/', '/about/', '/blog/', '/blog/blog-post/', '/events/', '/events/archive/', '/events/old-event/', '/events/test-event/', '/members/', '/members/acme/', '/news/', '/news/news-story/', '/products/', '/products/widget/'].sort());
  assert.equal(new Set(urls).size, urls.length, 'no address is listed twice');
  // Every address the tools added is a page the build made (the site's own lines are its own).
  for (const path of urls.filter(path => !['/', '/about/'].includes(path))) assert.ok(await readFile(join(root, 'dist', path, 'index.html')).then(() => true, () => false), `${path} was built`);
  assert.doesNotMatch(urls.join(' '), /hidden|unlisted|later|draft|feed|catalog/);
});

test('with sitemap: true, the sitemap the plugin makes lists the pages that list the tools as well, once', async t => {
  const { root, settings } = await fixture(t, { editorial: true });
  const { loadConfig } = await import('../src/core/config.mjs');
  await saveRecord(settings, payload());
  await saveRecord(await loadConfig(root, 'news'), { data: { title: 'News story', slug: 'news-story', draft: false, date: '2026-01-01T10:00', timezone: 'Europe/Copenhagen', introduction: 'Short.', tags: 'audio' }, body: 'Body.', images: [] });
  await writeFile(join(root, 'eleventy.config.mjs'), `import {contentPlugin,loadConfigs} from '11ty-content-tools/eleventy';import {frontendPlugin} from '11ty-content-tools/frontend';const settings=await loadConfigs(process.cwd(),['events','news','blog']);export default function(c){c.addPlugin(contentPlugin,{settings,sitemap:true});c.addPlugin(frontendPlugin,{settings});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false};}`);
  const p = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs'), '--config=eleventy.config.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(p.status, 0, p.stdout + p.stderr);
  const urls = [...(await readFile(join(root, 'dist/sitemap.xml'), 'utf8')).matchAll(/<loc>([^<]*)<\/loc>/g)].map(match => match[1].replace('https://events.example.test', ''));
  for (const path of ['/events/', '/events/archive/', '/events/test-event/', '/news/', '/news/news-story/', '/blog/']) assert.ok(urls.includes(path), `${path} is listed`);
  assert.equal(new Set(urls).size, urls.length, 'once each');
});
