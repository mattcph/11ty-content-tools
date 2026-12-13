import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fixture, payload, repo } from './helpers.mjs';
import { saveRecord } from '../src/core/records.mjs';
import { mergeSitemap } from '../src/eleventy.mjs';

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
  assert.match(merged, /<loc>https:\/\/events\.example\.test\/news\/story\/<\/loc>/);
  assert.match(merged, /<loc>https:\/\/site\.test\/about\/<\/loc>/, 'the site\'s own entries stay');
  assert.doesNotMatch(merged, /hidden|scheduled|feed\.xml/, 'noindex, scheduled and feed addresses stay out');
  assert.equal(await build("'merge'"), merged, 'building again gives the same sitemap');
  assert.equal([...(await build("'merge'", '1')).matchAll(/<loc>/g)].length, 2, 'a draft preview adds nothing');
});
