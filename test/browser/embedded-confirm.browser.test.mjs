import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { fixture } from '../helpers.mjs';
import { startServer } from '../../src/server.mjs';

const executablePath = process.env.CHROME_PATH || chromium.executablePath();
// In SCMS the form is shown in the app's own window, where the browser's confirm box is not one the reader can answer, so the question is asked in the page.
test('the form shown inside SCMS asks before it lets typed text go, in the page itself and not in the browser\'s own box', { skip: !existsSync(executablePath) }, async t => {
  const { root } = await fixture(t), server = await startServer({ site: root }); t.after(server.close);
  const meta = await (await fetch(`${server.origin}/api/meta?collection=events`, { headers: { 'x-content-tools-token': server.token } })).json();
  delete meta.recoveryVersion; // This transport only models loading and departure questions.
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  const boxes = [], errors = [];
  page.on('dialog', dialog => { boxes.push(dialog.message()); dialog.dismiss(); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${server.origin}/form/form.css`);
  await page.evaluate(async meta => {
    const { mountForm } = await import('/form/form.mjs');
    const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/form/form.css'; document.head.append(style);
    const host = document.createElement('div'); document.body.append(host);
    const transport = { async request(path) { if (path.startsWith('/api/meta')) return meta; if (path.startsWith('/api/records')) return []; throw new Error(`Unexpected ${path}`); } };
    window.closes = 0;
    window.form = mountForm(host, { transport, embedded: true, title: 'Events: first', onClose: () => { window.closes += 1; } });
    await window.form.open({ collection: 'events' });
  }, meta);
  await page.locator('#editor').waitFor({ state: 'visible' });
  const title = page.getByLabel('Title', { exact: true });
  // The bar of the sections has the name of what is open and Close, on the form's own bar: the name first, Close last.
  const bar = page.locator('nav[aria-label="Editor sections"]');
  assert.deepEqual(await bar.locator('> *').evaluateAll(items => items.map(item => item.className || item.dataset.section)), ['ct-bar-title', 'details', 'text', 'images', 'review', 'ct-close']);
  assert.equal(await bar.locator('.ct-bar-title').textContent(), 'Events: first');
  await page.evaluate(() => window.form.setTitle('Events: second'));
  assert.equal(await bar.locator('.ct-bar-title').textContent(), 'Events: second');
  await bar.locator('.ct-close').click();
  assert.equal(await page.evaluate(() => window.closes), 1, 'Close tells the page, which decides what to do');
  // The form has no list of its own to start from in the page: what is beside it opens an entry, and asks first.
  for (const id of ['#new', '#create-sample', '#load', '#record-search', '#archive-product']) assert.equal(await page.locator(id).isVisible(), false, `${id} is the list's`);
  assert.equal(await page.evaluate(() => window.form.mayLeave()), true, 'nothing typed, nothing to ask');
  await title.fill('Unsaved text');
  // Cancel keeps what was typed.
  let answer = page.evaluate(() => window.form.mayLeave());
  await page.locator('#ask').waitFor({ state: 'visible' });
  assert.match(await page.locator('#ask-text').textContent(), /Discard the unsaved changes in this form\?/);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await answer, false);
  await page.locator('#ask').waitFor({ state: 'hidden' });
  assert.equal(await title.inputValue(), 'Unsaved text');
  // Discarding lets it go.
  answer = page.evaluate(() => window.form.mayLeave());
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  assert.equal(await answer, true);
  assert.deepEqual(boxes, [], 'the browser\'s own box is never used there');
  assert.deepEqual(errors, []);
});
