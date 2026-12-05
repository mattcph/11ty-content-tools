import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { fixture } from '../helpers.mjs';
import { startServer } from '../../src/server.mjs';

const executablePath = process.env.CHROME_PATH || chromium.executablePath();
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20" width="40" height="20"><rect width="40" height="20" fill="#06c"/></svg>';
// A member is added in the form: its level is chosen from the site's levels, the first image is the logo (and may be an SVG), and what is saved is shown again.
test('a member is added with an SVG logo, and the logo is drawn when the member is opened again', { skip: !existsSync(executablePath) }, async t => {
  const { root } = await fixture(t, { members: true }), server = await startServer({ site: root }); t.after(server.close);
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${server.origin}/form/form.css`);
  await page.evaluate(async ({ token }) => {
    const { mountForm } = await import('/form/form.mjs');
    const { fetchTransport } = await import('/form/transport.mjs');
    const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/form/form.css'; document.head.append(style);
    const host = document.createElement('div'); document.body.append(host);
    window.form = mountForm(host, { transport: fetchTransport({ token }) });
    await window.form.open({ collection: 'members' });
  }, { token: server.token });
  await page.locator('#editor').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#save').textContent(), 'Save member');
  assert.deepEqual(await page.locator('#field-level option').allTextContents(), ['Choose', 'Sustaining Member', 'Full Member A', 'Member B', 'Observer']);
  assert.equal(await page.locator('#field-date').count(), 0, 'a member has no date');
  assert.match(await page.locator('#upload').getAttribute('accept'), /image\/svg\+xml/);
  await page.getByLabel('Name', { exact: true }).fill('Acme Audio');
  await page.locator('#field-level').selectOption('full-a');
  await page.locator('[data-section="text"]').click();
  await page.getByLabel('Short description').fill('Makes amplifiers.');
  await page.locator('[data-section="images"]').click();
  await page.locator('#upload').setInputFiles({ name: 'acme.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await page.locator('#image-list .image-row img').waitFor();
  assert.match(await page.locator('#image-list label.checkbox').first().textContent(), /Logo/);
  assert.match(await page.locator('#image-help').textContent(), /logo/);
  assert.equal(await page.locator('#image-list .image-row img').evaluate(image => image.src.startsWith('data:image/svg+xml')), true);
  await page.locator('#image-list [data-alt]').fill('Acme logo');
  await page.locator('[data-section="review"]').click();
  assert.match(await page.locator('#review-details').textContent(), /Full Member A/);
  await page.getByRole('button', { name: 'Save member', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Saved /members/acme-audio/' }).waitFor();
  assert.equal(await readFile(join(root, 'src/members/acme-audio.md'), 'utf8').then(text => /level: full-a/.test(text)), true);
  // Opened again, the stored logo comes back as a drawing, not a broken image.
  await page.evaluate(() => window.form.open({ collection: 'members', slug: 'acme-audio' }));
  await page.locator('[data-section="images"]').click();
  const image = page.locator('#image-list .image-row img');
  await image.waitFor();
  await page.waitForFunction(() => { const img = document.querySelector('#image-list .image-row img'); return img?.complete && img.naturalWidth > 0; });
  assert.equal(await image.evaluate(img => img.src.startsWith('blob:')), true);
  assert.deepEqual(errors, []);
});
