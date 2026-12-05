import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { fixture } from '../helpers.mjs';
import { startServer } from '../../src/server.mjs';

const executablePath = process.env.CHROME_PATH || chromium.executablePath();
test('the form shown inside SCMS asks before it discards, in the page itself and not in the browser\'s own box', { skip: !existsSync(executablePath) }, async t => {
  const { root } = await fixture(t), server = await startServer({ site: root }); t.after(server.close);
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  const boxes = [], errors = [];
  page.on('dialog', dialog => { boxes.push(dialog.message()); dialog.dismiss(); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${server.origin}/?collection=events&embedded=1#${server.token}`);
  await page.locator('#editor').waitFor({ state: 'visible' });
  const title = page.getByLabel('Title', { exact: true });
  await title.fill('Unsaved text');
  // Cancel keeps what was typed.
  await page.getByRole('button', { name: 'New event', exact: true }).click();
  await page.locator('#ask').waitFor({ state: 'visible' });
  assert.match(await page.locator('#ask-text').textContent(), /Discard the unsaved changes in this form\?/);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.locator('#ask').waitFor({ state: 'hidden' });
  assert.equal(await title.inputValue(), 'Unsaved text');
  // Discarding starts a new entry.
  await page.getByRole('button', { name: 'New event', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await page.locator('#ask').waitFor({ state: 'hidden' });
  await page.getByRole('status').filter({ hasText: 'New draft' }).waitFor();
  assert.equal(await title.inputValue(), '');
  assert.deepEqual(boxes, [], 'the browser\'s own box is never used there');
  assert.deepEqual(errors, []);
});
