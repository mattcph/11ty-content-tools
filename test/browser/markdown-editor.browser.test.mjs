import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { fixture, payload } from '../helpers.mjs';
import { startServer } from '../../src/server.mjs';

const executablePath = process.env.CHROME_PATH || chromium.executablePath();
test('the Markdown field is an editor with links and no image button, and it is the field that is saved', { skip: !existsSync(executablePath) }, async t => {
  const { root } = await fixture(t), server = await startServer({ site: root }); t.after(server.close);
  const headers = { 'x-content-tools-token': server.token, 'content-type': 'application/json' };
  assert.equal((await fetch(server.origin + '/api/save', { method: 'POST', headers, body: JSON.stringify(payload({ body: 'Saved **text** with [a link](/about/).' })) })).status, 200);
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1000, height: 1200 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${server.origin}/?collection=events&slug=test-event#${server.token}`);
  await page.getByRole('status').filter({ hasText: 'Loaded' }).waitFor();
  const body = page.getByLabel('Content (Markdown)', { exact: true });
  // An entry that is loaded is in the editor.
  assert.equal((await body.inputValue()).trim(), 'Saved **text** with [a link](/about/).');
  assert.match(await page.locator('.overtype-preview').first().textContent(), /Saved \*\*text\*\* with \[a link\]\(\/about\/\)/);
  // The toolbar has links and the usual formatting, and nothing for an image or a file.
  const titles = await page.locator('.overtype-toolbar button').evaluateAll(buttons => buttons.map(button => `${button.title} ${button.getAttribute('aria-label') || ''}`.toLowerCase()));
  assert.ok(titles.some(title => title.includes('link')), 'a link button');
  assert.ok(titles.some(title => title.includes('bold')), 'a bold button');
  assert.deepEqual(titles.filter(title => /image|picture|photo|upload|file|view|preview/.test(title)), [], 'no image or file button, and no preview button');
  // Typing is a change of the form, and is what is saved.
  await page.getByRole('button', { name: '2. Text', exact: true }).click();
  if (process.env.CONTENT_TOOLS_SCREENSHOTS) await page.screenshot({ path: '/tmp/content-tools-markdown-editor.png', fullPage: true });
  assert.equal(await page.locator('#status').textContent().then(text => /Unsaved/.test(text)), false);
  await body.fill('Changed text with [elsewhere](https://example.org/).');
  await page.getByRole('status').filter({ hasText: 'Unsaved changes' }).waitFor();
  assert.equal(await body.inputValue(), 'Changed text with [elsewhere](https://example.org/).');
  await page.getByRole('button', { name: 'Save event', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Saved /events/test-event/' }).waitFor();
  const saved = await (await fetch(`${server.origin}/api/record?slug=test-event`, { headers })).json();
  assert.equal(saved.body.trim(), 'Changed text with [elsewhere](https://example.org/).');
  // An image in the text is not accepted, where the entry had none.
  await page.getByRole('button', { name: '2. Text', exact: true }).click();
  await body.fill('Text ![a picture](/x.png) more.');
  await page.getByRole('button', { name: 'Save event', exact: true }).click();
  await page.locator('#error').filter({ hasText: 'Images are not added in the text' }).waitFor();
  // A new draft clears the editor without calling it a change.
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'New event', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'New draft' }).waitFor();
  assert.equal(await body.inputValue(), '');
  assert.equal(await page.locator('#status').textContent().then(text => /Unsaved/.test(text)), false);
  assert.deepEqual(errors, []);
  // The editor follows the system's light and dark, as the page does.
  const colours = async scheme => {
    const themed = await browser.newPage({ colorScheme: scheme });
    await themed.goto(`${server.origin}/?collection=events#${server.token}`);
    await themed.locator('.overtype-container').first().waitFor({ state: 'attached' });
    const css = await themed.locator('style.overtype-styles').first().textContent();
    await themed.close();
    return css;
  };
  assert.match(await colours('dark'), /#1D2D3E/i, 'the dark theme in the dark');
  assert.doesNotMatch(await colours('light'), /#1D2D3E/i, 'and not in the light');
});
