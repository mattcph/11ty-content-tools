import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { fixture } from '../helpers.mjs';
import { startServer } from '../../src/server.mjs';

const executablePath = process.env.CHROME_PATH || chromium.executablePath();
async function mounted(browser, server, slug = '') {
  const page = await browser.newPage();
  await page.goto(`${server.origin}/form/form.css`);
  await page.evaluate(async ({ token, slug }) => {
    const { mountForm } = await import('/form/form.mjs');
    const { fetchTransport } = await import('/form/transport.mjs');
    const host = document.createElement('div'); host.id = 'host'; document.body.replaceChildren(host);
    window.form = mountForm(host, { transport: fetchTransport({ token }), embedded: true });
    await window.form.open({ collection: 'events', slug });
  }, { token: server.token, slug });
  return page;
}

test('a fresh browser and a new port restore only the requested entry, including unsaved image bytes', { skip: !existsSync(executablePath) }, async t => {
  const { root } = await fixture(t), first = await startServer({ site: root });
  t.after(() => first.close());
  const original = await readFile(join(root, 'src/events/template-review.md'));
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await mounted(browser, first);
  await page.getByLabel('Title', { exact: true }).fill('Recovered draft');
  await page.getByRole('button', { name: '3. Images', exact: true }).click();
  const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#ff00ff' } }).png().toBuffer();
  await page.locator('#upload').setInputFiles({ name: 'recovery.png', mimeType: 'image/png', buffer: png });
  await page.locator('.image-row').waitFor();
  await page.getByLabel('Alt text', { exact: true }).fill('Unsaved magenta image');
  await page.waitForResponse(async response => response.request().method() === 'POST' && response.url().includes('/api/recovery') && response.request().postDataJSON().action === 'save' && response.ok());
  await page.close({ runBeforeUnload: false }); await first.close();
  const second = await startServer({ site: root }); t.after(() => second.close());
  assert.notEqual(first.origin, second.origin);
  const other = await mounted(browser, second, 'template-review');
  assert.equal(await other.locator('#recovery').isVisible(), false, 'a new-entry draft is not offered for another entry');
  await other.close();
  const offered = await mounted(browser, second);
  await offered.locator('#recovery').waitFor({ state: 'visible' });
  await offered.evaluate(() => window.form.leave());
  await offered.close();
  const restored = await mounted(browser, second);
  await restored.locator('#recovery').waitFor({ state: 'visible' });
  assert.equal(await restored.getByLabel('Title', { exact: true }).inputValue(), '');
  await restored.locator('#restore-draft').click();
  assert.equal(await restored.getByLabel('Title', { exact: true }).inputValue(), 'Recovered draft');
  assert.equal(await restored.locator('.image-row input[data-alt]').inputValue(), 'Unsaved magenta image');
  assert.equal(await restored.locator('.image-row img').getAttribute('src'), `data:image/*;base64,${png.toString('base64')}`);
  assert.equal(await restored.evaluate(() => window.form.isDirty()), true);
  assert.deepEqual(await readFile(join(root, 'src/events/template-review.md')), original);
  await restored.evaluate(() => window.form.leave());
  const discarded = await mounted(browser, second);
  assert.equal(await discarded.locator('#recovery').isVisible(), false, 'discarding restored work removes that copy; merely viewing it did not');
});

test('departure waits for an accepted save and a failed save keeps the dirty form available after release', { skip: !existsSync(executablePath) }, async t => {
  const { root } = await fixture(t), server = await startServer({ site: root }); t.after(() => server.close());
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await mounted(browser, server, 'template-review');
  let release, reached;
  const intercepted = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/save?*', async route => { reached(); await gate; await route.continue(); });
  await page.getByLabel('Title', { exact: true }).fill('Saved before departure');
  await page.evaluate(() => document.querySelector('#editor').requestSubmit());
  await intercepted;
  await page.evaluate(() => { window.departure = window.form.prepareLeave('check').then(reply => { window.reply = reply; return reply; }); });
  assert.equal(await page.locator('#host').evaluate(node => node.inert), true);
  assert.equal(await page.evaluate(() => window.reply), undefined);
  release();
  assert.deepEqual(await page.evaluate(() => window.departure), { dirty: false, saved: true });
  await page.evaluate(() => window.form.releaseLeave());
  await page.unroute('**/api/save?*');
  await page.route('**/api/save?*', route => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Changed by another writer.' }) }));
  await page.getByLabel('Title', { exact: true }).fill('Keep this after failure');
  assert.deepEqual(await page.evaluate(() => window.form.prepareLeave('save')), { dirty: true, saved: false });
  await page.evaluate(() => window.form.releaseLeave());
  assert.equal(await page.getByLabel('Title', { exact: true }).inputValue(), 'Keep this after failure');
  assert.equal(await page.locator('#host').evaluate(node => node.inert), false);
});
