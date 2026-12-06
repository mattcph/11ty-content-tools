import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { fixture } from '../helpers.mjs';
import { startServer } from '../../src/server.mjs';

const executablePath = process.env.CHROME_PATH || chromium.executablePath();
// The form is a part of a page: it is mounted in an element, reaches the tool through a transport it is given, and tells the page what happens. Here the transport
// is a fake that answers from the page itself, so no server is behind the form, and the page is a bare one that only has the module's own files.
test('the form mounts in any element with a transport it is given, and tells the page about loading, changing, saving and leaving', { skip: !existsSync(executablePath) }, async t => {
  const { root } = await fixture(t), server = await startServer({ site: root }); t.after(server.close);
  const meta = await (await fetch(`${server.origin}/api/meta?collection=events`, { headers: { 'x-content-tools-token': server.token } })).json();
  delete meta.recoveryVersion; // This deliberately minimal transport has no recovery service.
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${server.origin}/form/form.css`);
  await page.evaluate(async meta => {
    const { mountForm } = await import('/form/form.mjs');
    const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/form/form.css'; document.head.append(style);
    const host = document.createElement('div'); host.id = 'host'; document.body.append(host);
    const seen = window.seen = { calls: [], loaded: [], dirty: [], saved: [] };
    const transport = { async request(path, { body } = {}) {
      seen.calls.push([path, body ?? null]);
      if (path.startsWith('/api/meta')) return meta;
      if (path.startsWith('/api/records')) return [];
      if (path === '/api/save?collection=events') {
        if (!body.data.title) { const e = new Error('Give it a title.'); e.field = 'title'; throw e; }
        const data = { ...body.data, id: 'one', updated: '2027-01-01T00:00:00Z' };
        return { slug: data.slug, url: `/events/${data.slug}/`, data, form: data, body: body.body, dateOnly: [], etag: 'etag-1', legacyImage: false, images: [] };
      }
      throw new Error(`Unexpected ${path}`);
    } };
    window.form = mountForm(host, { transport, onLoaded: m => seen.loaded.push(m.collection), onDirty: v => seen.dirty.push(v), onSaved: s => seen.saved.push(s) });
    await window.form.open({ collection: 'events' });
  }, meta);
  // The tool is opened through the transport, scoped to its collection, and the page is told.
  await page.locator('#editor').waitFor({ state: 'visible' });
  assert.deepEqual(await page.evaluate(() => window.seen.loaded), ['events']);
  assert.deepEqual(await page.evaluate(() => window.seen.calls.map(call => call[0])), ['/api/meta?collection=events', '/api/records?collection=events']);
  assert.equal(await page.evaluate(() => [window.form.isDirty(), window.form.meta.singular]).then(value => value.join()), 'false,event');
  // Typing is a change, said once, and the form is the page's to ask about.
  const fillRest = () => page.evaluate(() => { for (const el of document.querySelectorAll('#editor [required]')) if (!el.value && el.id !== 'field-title') el.value = el.type === 'datetime-local' ? '2027-02-01T10:00' : 'text'; });
  await page.getByLabel('Title', { exact: true }).fill('A new event');
  await page.getByRole('status').filter({ hasText: 'Unsaved changes' }).waitFor();
  await fillRest();
  assert.deepEqual(await page.evaluate(() => window.seen.dirty), [true]);
  assert.equal(await page.evaluate(() => window.form.isDirty()), true);
  // A save is one request, and the page is told what was saved, so it can show it without asking again.
  await page.getByRole('button', { name: 'Save event', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Saved /events/' }).waitFor();
  const saved = await page.evaluate(() => window.seen.saved);
  assert.equal(saved.length, 1);
  assert.deepEqual([saved[0].kind, saved[0].title, saved[0].status, saved[0].url], ['saved', 'A new event', 'draft', `/events/${saved[0].slug}/`]);
  assert.equal(await page.evaluate(() => window.form.isDirty()), false);
  assert.deepEqual(await page.evaluate(() => window.seen.dirty), [true, false]);
  const sent = await page.evaluate(() => window.seen.calls.filter(call => call[0].startsWith('/api/save')).map(call => call[1]));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].data.title, 'A new event');
  // An error the tool names a field for is shown at the field.
  await page.getByRole('button', { name: 'New event', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'New draft' }).waitFor();
  await page.getByLabel('Title', { exact: true }).fill('x');
  await fillRest();
  await page.getByLabel('Title', { exact: true }).fill('');
  await page.locator('#field-title').evaluate(el => { el.required = false; });
  await page.locator('#field-slug').evaluate(el => { el.value = 'x'; });
  await page.getByRole('button', { name: 'Save event', exact: true }).click();
  await page.locator('#error').filter({ hasText: 'Give it a title.' }).waitFor();
  assert.equal(await page.locator('#field-title').getAttribute('aria-invalid'), 'true');
  // Leaving asks in the page when asked to, and lets go of what was typed when the page says so.
  assert.equal(await page.evaluate(() => window.form.isDirty()), true);
  await page.evaluate(() => window.form.leave());
  assert.equal(await page.evaluate(() => window.form.isDirty()), false);
  assert.deepEqual(errors, []);
});
