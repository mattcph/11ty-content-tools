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
  const linked = await open('?collection=events&slug=test-event&embedded=1');
  await linked.getByRole('status').filter({ hasText: 'Loaded' }).waitFor();
  assert.equal(await linked.getByLabel('Title', { exact: true }).inputValue(), 'Test event');
  assert.equal(new URL(linked.url()).search, '?collection=events');
  // The link has given the entry its type, so the form offers no way to change it.
  assert.equal(await linked.locator('#type-picker').isVisible(), false);
  assert.equal(await linked.locator('#back-to-tools').isVisible(), false, 'the link leaves nothing to go back to');
  assert.equal(await linked.locator('#collection-title').isVisible(), false, 'the list beside it names the tool');
  for (const id of ['#record-search', '#record-filter', '#records', '#load']) assert.equal(await linked.locator(id).isVisible(), false, `${id}: the entry is already loaded`);
  for (const id of ['#new', '#create-sample', '#archive-product', '#archive-panel']) assert.equal(await linked.locator(id).isVisible(), false, `${id}: the list beside it does that`);
  // A link to the collection alone is still the blank form.
  const blank = await open('?collection=events&embedded=1');
  await blank.locator('#editor').waitFor({ state: 'visible' });
  assert.equal(await blank.getByLabel('Title', { exact: true }).inputValue(), '');
  assert.equal(await blank.locator('#type-picker').isVisible(), false);
  // The same link without it is the form on its own, with its title, its type and the way back.
  const alone = await open('?collection=events');
  await alone.locator('#editor').waitFor({ state: 'visible' });
  for (const id of ['#type-picker', '#back-to-tools', '#collection-title', '#record-search', '#records', '#load']) assert.equal(await alone.locator(id).isVisible(), true, id);
  // A name no entry has is said, and the form stays blank.
  const missing = await open('?collection=events&slug=nothing-here');
  await missing.locator('#error').filter({ hasText: 'There is no event named nothing-here.' }).waitFor();
  assert.equal(await missing.getByLabel('Title', { exact: true }).inputValue(), '');
  assert.deepEqual(errors, []);
});
