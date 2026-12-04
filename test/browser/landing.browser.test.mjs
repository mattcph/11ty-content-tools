import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { fixture } from '../helpers.mjs';
import { startServer } from '../../src/server.mjs';

const executablePath = process.env.CHROME_PATH || chromium.executablePath();
test('landing cards open the correct forms, support back navigation and retain direct links', { skip: !existsSync(executablePath) }, async t => {
  const {root}=await fixture(t,{editorial:true}),server=await startServer({site:root});t.after(server.close);
  const browser=await chromium.launch({executablePath,headless:true});t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:900,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.url);await page.locator('#landing').waitFor({state:'visible'});
  assert.equal(await page.locator('.tool-card').count(),4);assert.equal(await page.locator('#workspace').isVisible(),false);
  const products=page.locator('.tool-card').filter({has:page.getByRole('heading',{name:'Products',exact:true})});
  assert.equal(await products.getByRole('link',{name:'Open Products'}).getAttribute('href'),'/?collection=products');
  for (const [key,label,event] of [['events','Events',true],['news','Basic News',false],['blog','Blog',false],['products','Products',false]]) {
    await page.getByRole('link',{name:`Open ${label}`,exact:true}).click();
    await page.locator('#editor').waitFor({state:'visible'});
    assert.equal(await page.getByLabel('Content type',{exact:true}).inputValue(),key);
    assert.equal(await page.locator('#collection-title').textContent(),label);
    assert.equal(await page.locator('#field-starts').count(),event?1:0);
    assert.equal(await page.locator('#landing').isVisible(),false);
    await page.goBack();await page.locator('#landing').waitFor({state:'visible'});
  }
  await page.getByRole('link',{name:'Open Events',exact:true}).click();await page.locator('#editor').waitFor({state:'visible'});
  await page.getByLabel('Title',{exact:true}).fill('Keep this unsaved text');
  page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('link',{name:'Back to tools',exact:true}).click();
  assert.equal(await page.getByLabel('Title',{exact:true}).inputValue(),'Keep this unsaved text');
  page.once('dialog',dialog=>dialog.accept());await page.getByRole('link',{name:'Back to tools',exact:true}).click();
  await page.locator('#landing').waitFor({state:'visible'});
  await page.goBack();await page.locator('#editor').waitFor({state:'visible'});
  assert.equal(await page.getByLabel('Title',{exact:true}).inputValue(),'');
  await page.getByRole('link',{name:'Back to tools',exact:true}).click();await page.locator('#landing').waitFor({state:'visible'});
  if(process.env.CONTENT_TOOLS_SCREENSHOTS)await page.screenshot({path:'/tmp/content-tools-landing-desktop.png',fullPage:true});
  await page.setViewportSize({width:360,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.CONTENT_TOOLS_SCREENSHOTS)await page.screenshot({path:'/tmp/content-tools-landing-mobile.png',fullPage:true});
  await page.goto(server.origin+'/?collection=blog');await page.locator('#editor').waitFor({state:'visible'});
  assert.equal(await page.getByLabel('Content type',{exact:true}).inputValue(),'blog');
  await page.getByRole('link',{name:'Back to tools',exact:true}).click();await page.locator('#landing').waitFor({state:'visible'});
  await page.reload();await page.locator('#landing').waitFor({state:'visible'});
  assert.deepEqual(errors,[]);
});
