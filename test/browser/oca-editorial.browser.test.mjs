import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {cp,mkdtemp,readFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,expect} from '@playwright/test';
import {repo} from '../helpers.mjs';
import {startServer} from '../../src/server.mjs';
import {loadConfig} from '../../src/core/config.mjs';
import {listRecords,readRecord} from '../../src/core/records.mjs';
const original=resolve(repo,'../sites/oca-alliance'),executablePath=process.env.CHROME_PATH||chromium.executablePath();
test('OCA samples work in every populated tool and render in the actual engine preview; legacy date-only editing stays accurate',{skip:!existsSync(executablePath)||!existsSync(join(original,'tools/editorial/plugin.mjs')),timeout:90000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'oca-editorial-browser-'));let engine,server,browser;
 t.after(async()=>{if(browser)await browser.close();if(server)await server.close();if(engine&&!engine.killed){engine.kill('SIGTERM');await new Promise(resolve=>{engine.once('exit',resolve);setTimeout(resolve,3000);});}await rm(root,{recursive:true,force:true});});
 for(const name of ['src','tools','content-originals','content-sources','eleventy.config.js','eleventy.standalone.config.mjs','eleventy.rules.mjs','scms.json','content-tools.config.json','package.json'])if(existsSync(join(original,name)))await cp(join(original,name),join(root,name),{recursive:true,preserveTimestamps:true});
 await symlink(join(original,'node_modules'),join(root,'node_modules'),'dir');
 const pkg=JSON.parse(await readFile(join(root,'node_modules/11ty-scms-engine/package.json'),'utf8')),bin=typeof pkg.bin==='string'?pkg.bin:pkg.bin.scms;
 engine=spawn(process.execPath,[join(root,'node_modules/11ty-scms-engine',bin),'serve','--root',root,'--editor-port','0','--draft-port','0','--json'],{cwd:root,env:{...process.env,SITE_ENV:'production'},stdio:['ignore','pipe','pipe']});
 let logs='';engine.stderr.on('data',data=>{logs=(logs+data).slice(-6000);});
 const ready=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Engine preview did not start: '+logs)),25000);engine.once('exit',code=>{clearTimeout(timer);reject(Error(`Engine exited ${code}: ${logs}`));});const lines=createInterface({input:engine.stdout});lines.on('line',line=>{try{const data=JSON.parse(line);if(data.event==='ready'){clearTimeout(timer);resolve(data);}if(data.event==='failed'){clearTimeout(timer);reject(Error(JSON.stringify(data)+logs));}}catch{}});});
 const preview=`http://127.0.0.1:${ready.draftPort}`;
 server=await startServer({site:root});browser=await chromium.launch({executablePath,headless:true});const page=await browser.newPage({viewport:{width:1100,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(server.url);await page.getByRole('link',{name:'Open Events',exact:true}).click();await page.locator('#editor').waitFor({state:'visible'});
 const samples={};
 for(const key of ['events','news','blog','products']){
  if(key!=='events'){await page.locator('#content-type').selectOption(key);await page.waitForFunction(value=>document.querySelector('#content-type').value===value&&!document.querySelector('#editing-fields').disabled,key);}
  await page.getByRole('button',{name:'Create sample draft',exact:true}).click();await page.locator('#sample-notice').waitFor({state:'visible'});
  const settings=await loadConfig(root,key),records=await listRecords(settings),sample=records.find(item=>item.sampleId===`content-tools/${key}/v1`);assert.ok(sample);samples[key]=await readRecord(settings,sample.slug);
  await page.getByRole('button',{name:'Create sample draft',exact:true}).click();await page.getByRole('status').filter({hasText:'Opened the existing sample'}).waitFor();assert.equal((await listRecords(settings)).filter(item=>item.sampleId).length,1);
  await page.locator('#record-filter').selectOption('samples');assert.equal(await page.locator(`#records option[value="${sample.slug}"]`).count(),1);
  const url=`${preview}${settings.urlPrefix}${sample.slug}/`;await expect.poll(async()=>{try{return (await fetch(url)).status;}catch{return 0;}},{timeout:20000}).toBe(200);
  const detail=await browser.newPage();await detail.goto(url);await detail.locator('h1').filter({hasText:samples[key].data.title}).waitFor();assert.equal(await detail.locator('meta[name=robots]').getAttribute('content'),'noindex, nofollow');assert.ok(await detail.locator('img').count()>0);
  await detail.setViewportSize({width:360,height:900});assert.ok(await detail.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.CONTENT_TOOLS_SCREENSHOTS&&key==='blog')await detail.screenshot({path:'/tmp/oca-blog-sample-mobile.png',fullPage:true});await detail.close();
 }
 await page.locator('#content-type').selectOption('news');await page.waitForFunction(()=>!document.querySelector('#editing-fields').disabled);await page.locator('#record-filter').selectOption('');
 const newsSettings=await loadConfig(root,'news'),legacySlug=newsSettings.legacyReviewSlugs[0],before=await readRecord(newsSettings,legacySlug);
 await page.locator('#records').selectOption(legacySlug);await page.getByRole('button',{name:'Load news item',exact:true}).click();await page.getByRole('status').filter({hasText:'Loaded'}).waitFor();assert.equal(await page.locator('#field-date').getAttribute('type'),'date');assert.equal(await page.locator('#field-date').inputValue(),before.data.date);
 await page.getByRole('button',{name:'2. Text',exact:true}).click();await page.locator('#field-body').fill(before.body+'\nBrowser review note.');await page.getByRole('button',{name:'Save news item',exact:true}).click();await page.getByRole('status').filter({hasText:'Saved /news/'}).waitFor();
 const after=await readRecord(newsSettings,legacySlug);assert.equal(after.data.date,before.data.date);assert.equal(after.data.permalink,before.data.permalink);assert.equal(after.data.contentStatus,'placeholder');
 await page.getByRole('button',{name:'Create sample draft',exact:true}).click();await page.locator('#sample-notice').waitFor({state:'visible'});await page.getByRole('button',{name:'Use as new draft',exact:true}).click();await page.getByRole('status').filter({hasText:'Created a separate draft'}).waitFor();assert.equal(await page.locator('#sample-notice').isVisible(),false);
 const run=spawnSync(process.execPath,[join(root,'tools/editorial/build-standalone.mjs')],{cwd:root,encoding:'utf8',env:{...process.env,SITE_ENV:'production',CONTENT_TOOLS_PREVIEW:'0'}});assert.equal(run.status,0,(run.stdout+run.stderr).slice(-4000));
 for(const key of ['news','events','blog','products']){const settings=await loadConfig(root,key);await assert.rejects(readFile(join(root,'dist',settings.urlPrefix,samples[key].slug,'index.html')),{code:'ENOENT'});}
 assert.deepEqual(errors,[]);
});
