import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fixture,repo,payload} from './helpers.mjs';
import {loadConfig} from '../src/core/config.mjs';
import {saveRecord} from '../src/core/records.mjs';
import {installFrontend} from '../src/frontend.mjs';

test('public frontend emits independent pages, paginated lists, full HTML product cards and a scoped catalogue',async t=>{
 const {root,settings}=await fixture(t,{editorial:true,products:true});
 await installFrontend(root);const installed=await installFrontend(root);assert.equal(installed.created.length,0);assert.ok(installed.kept.length>0);
 const base=await readFile(join(root,'src/_includes/content-tools/base.njk'),'utf8');await installFrontend(root);assert.equal(await readFile(join(root,'src/_includes/content-tools/base.njk'),'utf8'),base);
 await saveRecord(settings,payload());
 for(const type of ['news','blog']){
  const conf=await loadConfig(root,type);
  for(let n=0;n<14;n++)await saveRecord(conf,{data:{title:`${type} ${n}`,slug:`${type}-${n}`,date:'2026-01-01T10:00',timezone:'Europe/Copenhagen',draft:false,introduction:'Plain introduction.',tags:'topic',relatedPosts:true},body:'Visible **body**.',images:[]});
 }
 await writeFile(join(root,'eleventy.config.mjs'),`import {contentPlugin,loadConfigs} from '11ty-content-tools/eleventy';import {frontendPlugin} from '11ty-content-tools/frontend';const settings=await loadConfigs(process.cwd());export default function(c){c.addPlugin(contentPlugin,{settings,sitemap:true});c.addPlugin(frontendPlugin,{settings});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false};}`);
 const result=spawnSync(process.execPath,[join(repo,'node_modules/@11ty/eleventy/cmd.cjs')],{cwd:root,encoding:'utf8'});assert.equal(result.status,0,result.stdout+result.stderr);
 for(const path of ['events/test-event','blog/blog-0','news/news-0']){
  const html=await readFile(join(root,'dist',path,'index.html'),'utf8');assert.match(html,/<h1>/);assert.match(html,/ct-prose/);assert.match(html,/assets\/content-tools\/content.css/);assert.doesNotMatch(html,/x-content-tools-token|sign.in|password/i);
 }
 for(const type of ['news','blog']){
  assert.match(await readFile(join(root,`dist/${type}/page/2/index.html`),'utf8'),/Page 2 of 2/);
  assert.match(await readFile(join(root,`dist/${type}/index.html`),'utf8'),/\/page\/2\//);
 }
 assert.deepEqual(JSON.parse(await readFile(join(root,'dist/products/catalog.json'),'utf8')),[]);
 assert.match(await readFile(join(root,'dist/products/index.html'),'utf8'),/No products to show/);
 assert.ok(await readFile(join(root,'dist/assets/content-tools/search-core.js')));
});
