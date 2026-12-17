import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import sharp from 'sharp';
import { fixture, repo, existing } from './helpers.mjs';
import { loadConfig, loadConfigs } from '../src/core/config.mjs';
import { saveRecord, readRecord, listRecords } from '../src/core/records.mjs';
import { readingMinutes, relatedPosts } from '../src/blog.mjs';
import { startServer } from '../src/server.mjs';

const content = (slug, more = {}) => ({ data: { title: `Title ${slug}`, slug, draft: false, date: '2026-01-01T10:00', timezone: 'Europe/Copenhagen', introduction: 'Short introduction.', tags: 'audio', ...more }, body: 'The **full** content.', images: [] });
test('Basic News and Blog require no event dates or venue, and share gallery and metadata behaviour', async t => {
  const { root } = await fixture(t, { editorial: true });
  const bytes = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#276abc' } }).png().toBuffer();
  for (const type of ['basic-news','blog']) {
    const settings = await loadConfig(root, type);
    assert.equal(settings.fields.some(field => ['starts','ends','location','registrationUrl'].includes(field.key)), false);
    const data = content('shared-slug', { extraMetadata: { keep: true } });
    data.images = [{ source:'new', clientId:'hero', data:bytes.toString('base64'), alt:'A test image' }];
    const saved = await saveRecord(settings, data);
    assert.equal(saved.data.starts, undefined); assert.equal(saved.data.ends, undefined);
    assert.equal(saved.data.contentType, type); assert.ok(saved.data.tags.includes(settings.collection));
    assert.equal(saved.data.images.length, 1);
    const next = await saveRecord(settings, existing(saved, { body:'Revised content.' }));
    assert.equal(next.data.id, saved.data.id); assert.deepEqual(next.data.extraMetadata, {keep:true});
    assert.equal(next.data.heroImage, saved.data.heroImage);
    assert.ok(next.data.images[0].src.startsWith(`/assets/images/${settings.collection}/`));
    assert.equal((await listRecords(settings)).length, 1);
  }
  const news = await readRecord(await loadConfig(root,'news'),'shared-slug'), blog = await readRecord(await loadConfig(root,'blog'),'shared-slug');
  assert.notEqual(news.data.id,blog.data.id);
});
test('Blog extras stay optional; categories normalize, and author details require a byline', async t => {
  const { root } = await fixture(t); const settings = await loadConfig(root,'blog');
  const plain = await saveRecord(settings,content('plain-post')); assert.deepEqual(plain.data.categories,[]);
  await assert.rejects(saveRecord(settings,content('missing-author',{authorProfile:'https://author.example.test/'})),/author name/);
  const saved = await saveRecord(settings,content('full-post',{author:'An author',authorProfile:'https://author.example.test/',authorBio:'Biography.',categories:'Audio, Protocols, Audio',relatedPosts:true}));
  assert.deepEqual(saved.data.categories,['Audio','Protocols']); assert.equal(saved.data.relatedPosts,true);
});
test('reading time is estimated from prose; related posts need shared topics and must be public', () => {
  assert.equal(readingMinutes('word '.repeat(450)),2);
  assert.equal(readingMinutes('One word.\n```js\n'+ 'code '.repeat(500)+'\n```'),1);
  const item = (url, data = {}) => ({url,data:{date:'2026-01-01',tags:['blog'],...data}});
  const posts = [item('/blog/self/',{categories:['Audio']}),item('/blog/match/',{categories:['Audio']}),item('/blog/unrelated/'),item('/blog/draft/',{categories:['Audio'],draft:true}),item('/blog/scheduled/',{categories:['Audio'],date:'2099-01-01'}),item('/blog/noindex/',{categories:['Audio'],noindex:true})];
  assert.deepEqual(relatedPosts(posts,'/blog/self/',['blog'],['Audio']).map(item=>item.url),['/blog/match/']);
  assert.deepEqual(relatedPosts(posts,'/blog/self/',['blog'],[]),[]);
});
test('one server serves separate News and Blog forms and record lists', async t => {
  const { root } = await fixture(t, { editorial: true });
  const server = await startServer({site:root,collection:'basic-news'});t.after(server.close);
  assert.equal(new URL(server.url).searchParams.get('collection'),'news');
  const headers={'x-content-tools-token':server.token,'content-type':'application/json'};
  const get=async path=>(await fetch(server.origin+path,{headers})).json();
  const meta=await get('/api/meta');assert.equal(meta.collection,'news');assert.equal(meta.singular,'news item');assert.equal(meta.collections.length,5);
  assert.equal(meta.fields.some(field=>field.key==='starts'),false);
  const blog=await get('/api/meta?collection=blog');assert.ok(blog.fields.some(field=>field.key==='categories'));
  const saved=await fetch(server.origin+'/api/save?collection=news',{method:'POST',headers,body:JSON.stringify(content('story'))});assert.equal(saved.status,200,await saved.clone().text());
  assert.equal((await get('/api/records?collection=news')).length,1);assert.equal((await get('/api/records?collection=blog')).length,0);
  assert.equal((await fetch(server.origin+'/api/meta?collection=unknown',{headers})).status,400);
});
test('News and Blog build pages, feeds, sitemap, reading time and related posts in standalone and engine builds', async t => {
  const engine=fileURLToPath(new URL('../../11ty-scms-engine/bin/scms.mjs',import.meta.url));
  const {root}=await fixture(t,{editorial:true,engine:existsSync(engine)});
  const settings=await loadConfigs(root),news=settings.find(s=>s.collection==='news'),blog=settings.find(s=>s.collection==='blog');
  await saveRecord(news,content('news-story'));
  await saveRecord(blog,content('first-post',{tags:'news, audio',categories:'Audio',author:'An author',authorProfile:'https://author.example.test/',authorBio:'An optional biography.',relatedPosts:true}));
  await saveRecord(blog,content('related-post',{categories:'Audio'}));
  await saveRecord(blog,content('draft-post',{draft:true,categories:'Audio'}));
  await saveRecord(blog,content('scheduled-post',{date:'2099-01-01T10:00',categories:'Audio'}));
  const setup=`import {contentPlugin,loadConfigs} from '11ty-content-tools/eleventy';const settings=await loadConfigs(process.cwd());`;
  await writeFile(join(root,'eleventy.config.mjs'),setup+`export default function(c){c.addPlugin(contentPlugin,{settings,sitemap:true});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false};}`);
  const standalone=spawnSync(process.execPath,[join(repo,'node_modules/@11ty/eleventy/cmd.cjs'),'--config=eleventy.config.mjs'],{cwd:root,encoding:'utf8'});assert.equal(standalone.status,0,standalone.stdout+standalone.stderr);
  const paths=['news/news-story/index.html','blog/first-post/index.html','news/feed.xml','blog/feed.xml','sitemap.xml'];
  const files=await Promise.all(paths.map(file=>readFile(join(root,'dist',file),'utf8')));
  assert.doesNotMatch(files[0],/Starts|Ends|Timezone|Location/);assert.match(files[0],/The <strong>full<\/strong> content/);
  assert.match(files[1],/1 min read \(estimated\)/);assert.match(files[1],/An optional biography/);assert.match(files[1],/Related posts/);assert.match(files[1],/\/blog\/related-post\//);assert.doesNotMatch(files[1],/draft-post|scheduled-post/);
  assert.match(files[2],/Title news-story/);assert.doesNotMatch(files[2],/Title first-post/);
  assert.match(files[3],/Title first-post/);assert.doesNotMatch(files[3],/news-story|draft-post|scheduled-post/);
  assert.match(files[4],/\/news\/news-story\//);assert.match(files[4],/\/blog\/first-post\//);assert.doesNotMatch(files[4],/draft-post|scheduled-post/);
  if(existsSync(engine)){
    await writeFile(join(root,'engine.config.mjs'),setup+`import {scms} from '11ty-scms-engine';export default scms({plugins:[(c,site)=>contentPlugin(c,{settings,preview:site.edit,sitemap:true})]});`);
    await writeFile(join(root,'scms.json'),JSON.stringify({schema:1,name:'Editorial integration test',src:'src',output:'_site',config:'engine.config.mjs',engine:'^0.1.0'}));
    const build=spawnSync(process.execPath,[engine,'build','--root',root],{encoding:'utf8'});assert.equal(build.status,0,build.stdout+build.stderr);
    for(let i=0;i<paths.length;i++)assert.equal(await readFile(join(root,'_site',paths[i]),'utf8'),files[i],paths[i]);
  }
});

test('the tick under the introduction decides whether an entry prints it on its own page, and a collection sets the default for entries with none', async t => {
  const { newsData } = await import('../src/eleventy.mjs');
  assert.equal(newsData().eleventyComputed.introShown({}), true);
  assert.equal(newsData({ showIntro: false }).eleventyComputed.introShown({}), false);
  assert.equal(newsData({ showIntro: false }).eleventyComputed.introShown({ introOnPage: true }), true);
  assert.equal(newsData().eleventyComputed.introShown({ introOnPage: false }), false);
  assert.equal(newsData({ showTitle: false }).eleventyComputed.titleShown({}), false);

  const { root } = await fixture(t, { editorial: true });
  const news = (await loadConfigs(root)).find(s => s.collection === 'news');
  assert.deepEqual(news.fields.slice(news.fields.findIndex(f => f.key === 'introduction'), -1).map(f => [f.key, f.type, f.label]),
    [['introduction', 'textarea', 'Introduction'], ['introOnPage', 'checkbox', 'Show on article page also.']]);
  await saveRecord(news, content('ticked', { introOnPage: true }));
  await saveRecord(news, content('unticked', { introOnPage: false }));
  // The example site carries its own older copy of the templates: the package's own are what is tried here.
  await cp(join(repo, 'frontend', 'templates'), join(root, 'src', '_includes', 'content-tools'), { recursive: true, force: true });
  await writeFile(join(root, 'src', 'news', 'news.11tydata.js'), `import {newsData} from '11ty-content-tools/eleventy';export default newsData({layout:'content-tools/news.njk',showTitle:false});`);
  await writeFile(join(root, 'eleventy.config.mjs'), `import {contentPlugin,loadConfigs} from '11ty-content-tools/eleventy';import {frontendPlugin} from '11ty-content-tools/frontend';const settings=await loadConfigs(process.cwd());export default function(c){c.addPlugin(contentPlugin,{settings});c.addPlugin(frontendPlugin,{settings});return {dir:{input:'src',output:'dist'}};}`);
  const built = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs'), '--config=eleventy.config.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const ticked = await readFile(join(root, 'dist', 'news', 'ticked', 'index.html'), 'utf8');
  const unticked = await readFile(join(root, 'dist', 'news', 'unticked', 'index.html'), 'utf8');
  assert.match(ticked, /class="ct-intro"/); assert.doesNotMatch(unticked, /class="ct-intro"/);
  assert.doesNotMatch(ticked, /<h1>/);
  assert.match(unticked, /The <strong>full<\/strong> content/);
});
