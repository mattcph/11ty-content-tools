import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fixture, payload, repo } from './helpers.mjs';
import { saveRecord } from '../src/core/records.mjs';
import { publicEntries, sitemapXml } from '../src/eleventy.mjs';

const config = `import {eventsPlugin,loadConfig} from '11ty-content-tools/eleventy';
const settings=await loadConfig(process.cwd());
export default function(c){c.addPlugin(eventsPlugin,{settings,sitemap:true,preview:process.env.CONTENT_TOOLS_PREVIEW==='1'});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false};}`;
const run = (root, file = 'eleventy.config.mjs', env = {}) => {
  const p = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs'), '--config=' + file], { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' });
  assert.equal(p.status, 0, p.stdout + p.stderr);
};
test('public sitemap covers all content kinds, excludes private URLs, deduplicates canonical URLs and uses real update dates', () => {
  const entries = publicEntries([
    {url:'/',data:{}}, {url:'/products/widget/',data:{updated:'2026-01-02T10:00Z'}}, {url:'/news/story/',data:{date:'2026-01-01'}}, {url:'/events/meeting/',data:{date:'2026-01-01',starts:'2028-01-01T10:00Z'}},
    {url:'/duplicate/',data:{canonical:'/products/widget/'}}, {url:'/draft/',data:{draft:true}}, {url:'/scheduled/',data:{date:'2099-01-01'}}, {url:'/noindex/',data:{noindex:true}}, {url:'/feed.xml',data:{}}, {url:'/elsewhere/',data:{canonical:'https://external.test/'}}
  ],{baseUrl:'https://site.test',now:Date.parse('2026-12-03')});
  assert.equal(entries.length,4); assert.equal(entries.filter(x=>x.lastmod).length,1);
  assert.match(sitemapXml(entries),/2026-01-02T10:00:00.000Z/);
});
test('a saved event builds its page, RSS and sitemap with Eleventy alone; drafts and scheduled items stay out', async t => {
  const { root, settings } = await fixture(t);
  const require = createRequire(join(root,'package.json'));
  assert.throws(()=>require.resolve('11ty-scms-engine'),/Cannot find module/);
  await saveRecord(settings,payload());
  await mkdir(join(root,'src/products'),{recursive:true}); await mkdir(join(root,'src/news'),{recursive:true});
  await writeFile(join(root,'src/products/widget.md'),'---\ntitle: Test product\npermalink: /products/widget/\n---\nTest product.');
  await writeFile(join(root,'src/news/story.md'),'---\ntitle: Test news\npermalink: /news/story/\n---\nTest news.');
  const unlisted=payload();unlisted.data.slug='noindex';unlisted.data.noindex=true;await saveRecord(settings,unlisted);
  const later=payload(); later.data.slug='scheduled'; later.data.date='2099-01-01T10:00Z'; await saveRecord(settings,later);
  await writeFile(join(root,'eleventy.config.mjs'),config); run(root);
  const page=await readFile(join(root,'dist/events/test-event/index.html'),'utf8'); assert.match(page,/<h1>Test event<\/h1>/); assert.match(page,/Test <strong>event<\/strong>/);
  const rss=await readFile(join(root,'dist/events/feed.xml'),'utf8'); assert.match(rss,/<title>Test event<\/title>/); assert.match(rss,/<pubDate>/); assert.doesNotMatch(rss,/template-review|scheduled|noindex/);
  const sitemap=await readFile(join(root,'dist/sitemap.xml'),'utf8'); assert.match(sitemap,/https:\/\/events.example.test\/events\/test-event\//); assert.match(sitemap,/\/products\/widget\//);assert.match(sitemap,/\/news\/story\//);assert.doesNotMatch(sitemap,/template-review|scheduled|feed.xml|noindex/);
  await assert.rejects(readFile(join(root,'dist/events/template-review/index.html')), {code:'ENOENT'});
  await assert.rejects(readFile(join(root,'dist/events/scheduled/index.html')), {code:'ENOENT'});
  run(root,'eleventy.config.mjs',{CONTENT_TOOLS_PREVIEW:'1'});
  assert.match(await readFile(join(root,'dist/events/template-review/index.html'),'utf8'),/noindex, nofollow/);
  assert.doesNotMatch(await readFile(join(root,'dist/events/feed.xml'),'utf8'),/<item>/);
  assert.doesNotMatch(await readFile(join(root,'dist/sitemap.xml'),'utf8'),/<url>/);
});
test('the app engine uses the same site-owned plugin and produces the same event, RSS and sitemap', { skip: !existsSync(fileURLToPath(new URL('../../11ty-scms-engine/bin/scms.mjs',import.meta.url))) }, async t => {
  const { root, settings } = await fixture(t,{engine:true});
  await saveRecord(settings,payload()); await writeFile(join(root,'eleventy.config.mjs'),config);run(root);
  const paths=['events/test-event/index.html','events/feed.xml','sitemap.xml'];
  const standalone=await Promise.all(paths.map(file=>readFile(join(root,'dist',file),'utf8')));
  await writeFile(join(root,'engine.config.mjs'),`import {scms} from '11ty-scms-engine';import {eventsPlugin,loadConfig} from '11ty-content-tools/eleventy';const settings=await loadConfig(process.cwd());export default scms({plugins:[(c,site)=>eventsPlugin(c,{settings,preview:site.edit,sitemap:true})]});`);
  await writeFile(join(root,'scms.json'),JSON.stringify({schema:1,name:'Events integration test',src:'src',output:'_site',config:'engine.config.mjs',engine:'^0.1.0'}));
  const engine=fileURLToPath(new URL('../../11ty-scms-engine/bin/scms.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[engine,'build','--root',root],{encoding:'utf8'});assert.equal(result.status,0,result.stdout+result.stderr);
  for (let i=0;i<paths.length;i++) assert.equal(await readFile(join(root,'_site',paths[i]),'utf8'),standalone[i],paths[i]);
});
