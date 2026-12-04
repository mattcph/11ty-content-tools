import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { fixture, payload } from '../helpers.mjs';
import { startServer } from '../../src/server.mjs';

const executablePath = process.env.CHROME_PATH || chromium.executablePath();
test('a link that names an entry opens it for editing, and a link that names none says so', { skip: !existsSync(executablePath) }, async t => {
  const { root } = await fixture(t), server = await startServer({ site: root }); t.after(server.close);
  const headers = { 'x-content-tools-token': server.token, 'content-type': 'application/json' };
  assert.equal((await fetch(server.origin + '/api/save', { method: 'POST', headers, body: JSON.stringify(payload()) })).status, 200);
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const errors = [];
  // Each link is opened in a page of its own: a link that only differs by what follows the # would not load the page again.
  const open = async query => {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${server.origin}/${query}#${server.token}`);
    return page;
  };
  // The entry is opened with its fields filled in, and the entry is not kept in the address.
  const linked = await open('?collection=events&slug=test-event');
  await linked.getByRole('status').filter({ hasText: 'Loaded' }).waitFor();
  assert.equal(await linked.getByLabel('Title', { exact: true }).inputValue(), 'Test event');
  assert.equal(new URL(linked.url()).search, '?collection=events');
  // A link to the collection alone is still the blank form.
  const blank = await open('?collection=events');
  await blank.locator('#editor').waitFor({ state: 'visible' });
  assert.equal(await blank.getByLabel('Title', { exact: true }).inputValue(), '');
  // A name no entry has is said, and the form stays blank.
  const missing = await open('?collection=events&slug=nothing-here');
  await missing.locator('#error').filter({ hasText: 'There is no event named nothing-here.' }).waitFor();
  assert.equal(await missing.getByLabel('Title', { exact: true }).inputValue(), '');
  assert.deepEqual(errors, []);
});
