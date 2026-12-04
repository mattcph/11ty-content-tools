import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import {chromium} from '@playwright/test';
import sharp from 'sharp';
import {fixture,repo,payload} from '../helpers.mjs';
import {loadConfig} from '../../src/core/config.mjs';
import {saveRecord} from '../../src/core/records.mjs';
const executablePath=process.env.CHROME_PATH||chromium.executablePath();
test('public pages work directly without login or JavaScript; catalogue filters, history, zoom and mobile layout enhance them', {skip:!existsSync(executablePath)},async t=>{
 const {root,settings}=await fixture(t,{editorial:true,products:true});await saveRecord(settings,payload());
 for(const type of ['news','blog'])await saveRecord(await loadConfig(root,type),{data:{title:`Public ${type}`,slug:'public',date:'2026-01-01T10:00',timezone:'Europe/Copenhagen',draft:false,introduction:'Public introduction.'},body:'Public **body**.',images:[]});
 const products=await loadConfig(root,'products'),png=await sharp({create:{width:1000,height:800,channels:3,background:'#276abc'}}).png().toBuffer();
 for(const [slug,status,draft]of [['amplifier','current',false],['retired','discontinued',false],['private','current',true]])await saveRecord(products,{data:{slug,title:slug,manufacturer:'template-review',productType:'template',status,draft,shortDescription:'Catalogue test record.'},body:'Product **body**.',images:[{source:'new',clientId:'main',data:png.toString('base64'),alt:'Product picture'}]});
 await writeFile(join(root,'eleventy.config.mjs'),`import {contentPlugin,loadConfigs} from '11ty-content-tools/eleventy';import {frontendPlugin} from '11ty-content-tools/frontend';const settings=await loadConfigs(process.cwd());export default function(c){c.addPlugin(contentPlugin,{settings,sitemap:true});c.addPlugin(frontendPlugin,{settings});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false};}`);
 const built=spawnSync(process.execPath,[join(repo,'node_modules/@11ty/eleventy/cmd.cjs')],{cwd:root,encoding:'utf8'});assert.equal(built.status,0,built.stdout+built.stderr);
 const output=join(root,'dist'),server=createServer(async(req,res)=>{try{const path=resolve(output,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!path.startsWith(output+'/')&&path!==output)throw Error();const file=path.endsWith('.js')||path.endsWith('.css')||path.endsWith('.json')||path.endsWith('.webp')?path:join(path,'index.html');const mime=file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':file.endsWith('.webp')?'image/webp':'text/html';res.setHeader('content-type',mime);res.end(await readFile(file));}catch{res.writeHead(404);res.end('Not found');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 const origin=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({executablePath,headless:true});t.after(()=>browser.close());
 const noJS=await browser.newContext({javaScriptEnabled:false}),plain=await noJS.newPage();
 for(const path of ['/events/test-event/','/blog/public/','/news/public/','/products/retired/']){const response=await plain.goto(origin+path);assert.equal(response.status(),200);assert.ok(await plain.locator('h1').isVisible());assert.match(await plain.locator('.ct-prose').textContent(),/body|event/i);}
 await plain.goto(origin+'/products/');assert.equal(await plain.locator('#product-link-list .product-card').count(),2);assert.equal(await plain.getByRole('link',{name:'retired',exact:true}).isVisible(),true);assert.equal(await plain.locator('a[href="/products/private/"]').count(),0);
 const page=await browser.newPage({viewport:{width:1000,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/products/?keep=value');await page.locator('#product-filters').waitFor({state:'visible'});assert.equal(await page.locator('#product-grid .product-card').count(),1);
 await page.getByLabel('Status',{exact:true}).selectOption('all');await page.waitForFunction(()=>document.querySelectorAll('#product-grid .product-card').length===2);assert.match(page.url(),/keep=value/);
 await page.getByLabel('Search',{exact:true}).fill('retired');await page.waitForFunction(()=>document.querySelectorAll('#product-grid .product-card').length===1);assert.match(await page.locator('#product-grid').textContent(),/retired/);
 await page.goBack();await page.waitForFunction(()=>document.querySelectorAll('#product-grid .product-card').length===2);
 await page.goto(origin+'/products/amplifier/');await page.locator('[data-product-zoom]').first().click();await page.locator('dialog').waitFor({state:'visible'});await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'hidden'});
 if(process.env.CONTENT_TOOLS_SCREENSHOTS)await page.screenshot({path:'/tmp/content-tools-public-product.png',fullPage:true});
 await page.setViewportSize({width:360,height:900});for(const path of ['/products/amplifier/','/products/','/events/test-event/','/blog/public/','/news/public/']){await page.goto(origin+path);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path);}
 if(process.env.CONTENT_TOOLS_SCREENSHOTS)await page.screenshot({path:'/tmp/content-tools-public-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);
});
