import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { readRecovery, writeRecovery } from '../src/core/draft-recovery.mjs';
import { startServer } from '../src/server.mjs';
import { createRecovery } from '../public/form/recovery.mjs';

const snapshot = (entry, title = 'Unsaved') => ({ record: entry === '@new' ? null : { slug: entry, etag: 'original-revision' }, form: { title }, images: [], hero: '' });
const save = (writer, entry, title) => ({ action: 'save', writer, entry, snapshot: snapshot(entry, title) });

test('private recovery is isolated by site, collection and entry, with private files and no content writes', async t => {
  const { root } = await fixture(t), settings = await loadConfig(root);
  assert.equal(await readRecovery(settings, { entry: 'template-review' }), null);
  const original = await readFile(join(root, 'src/events/template-review.md'));
  await writeRecovery(settings, save(randomUUID(), 'template-review'));
  const found = await readRecovery(settings, { entry: 'template-review' });
  assert.equal(found.snapshot.record.etag, 'original-revision');
  assert.equal(found.snapshot.form.title, 'Unsaved');
  assert.equal(await readRecovery(settings, { entry: '@new' }), null);
  assert.equal(await readRecovery(await loadConfig(root, 'blog'), { entry: 'template-review' }), null);
  assert.deepEqual(await readFile(join(root, 'src/events/template-review.md')), original);
  const folder = join(root, '.content-tools/drafts/v1/events');
  const [entryFolder] = await readdir(folder), [file] = await readdir(join(folder, entryFolder));
  assert.equal((await stat(join(folder, entryFolder, file))).mode & 0o777, 0o600);
});

test('recovery images travel separately and their exact bytes survive a large gallery', async t => {
  const { root } = await fixture(t), settings = await loadConfig(root), writer = randomUUID();
  const bytes = Buffer.alloc(10 * 1024 * 1024, 37);
  const { asset } = await writeRecovery(settings, { action: 'asset', entry: '@new', writer, data: bytes.toString('base64') });
  const saved = snapshot('@new');
  saved.images = Array.from({ length: 16 }, (_, index) => ({ source: 'new', clientId: String(index), recoveryAsset: asset, alt: `Image ${index}` }));
  await writeRecovery(settings, { action: 'save', entry: '@new', writer, snapshot: saved });
  assert.equal((await readRecovery(settings, { entry: '@new' })).snapshot.images.length, 16);
  assert.deepEqual(Buffer.from((await readRecovery(settings, { entry: '@new', asset })).data, 'base64'), bytes);
  await assert.rejects(writeRecovery(settings, { action: 'asset', entry: '@new', writer, data: bytes.toString('base64') + 'AAAA' }), { status: 413 });
});

test('another form owns a separate copy and discard never removes its work', async t => {
  const { root } = await fixture(t), settings = await loadConfig(root), first = randomUUID(), second = randomUUID();
  await writeRecovery(settings, save(first, '@new', 'First form'));
  await writeRecovery(settings, save(second, '@new', 'Second form'));
  const current = await readRecovery(settings, { entry: '@new' });
  await writeRecovery(settings, { action: 'discard', writer: current.writer, entry: '@new' });
  const remaining = await readRecovery(settings, { entry: '@new' });
  assert.ok(remaining);
  assert.notEqual(remaining.writer, current.writer);
  assert.equal(remaining.snapshot.form.title, current.writer === first ? 'Second form' : 'First form');
});

test('private text recovery preserves supported large text and keeps its previous copy on an oversized update', async t => {
  const { root } = await fixture(t), settings = await loadConfig(root), writer = randomUUID();
  const body = save(writer, '@new', 'Large recovery');
  body.snapshot.form.body = 'x'.repeat(3 * 1024 * 1024);
  await writeRecovery(settings, body);
  assert.equal((await readRecovery(settings, { entry: '@new' })).snapshot.form.body.length, 3 * 1024 * 1024);
  body.snapshot.form.body = 'x'.repeat(65 * 1024 * 1024);
  await assert.rejects(writeRecovery(settings, body), { status: 413 });
  assert.equal((await readRecovery(settings, { entry: '@new' })).snapshot.form.title, 'Large recovery');
});

test('recovery refuses traversal, links, wrong entry ownership and unknown formats', async t => {
  const { root } = await fixture(t), settings = await loadConfig(root), writer = randomUUID();
  await assert.rejects(writeRecovery(settings, save(writer, '../../escape')), /slug/);
  await assert.rejects(writeRecovery(settings, { ...save(writer, '@new'), snapshot: snapshot('another-entry') }), { status: 409 });
  await assert.rejects(readRecovery(settings, { entry: '@new', asset: '../../escape' }), /Invalid recovery asset/);
  await writeRecovery(settings, save(writer, '@new'));
  const base = join(root, '.content-tools/drafts/v1/events'), [entry] = await readdir(base);
  const file = join(base, entry, `${writer}.json`);
  await writeFile(file, JSON.stringify({ schema: 99 }));
  await assert.rejects(readRecovery(settings, { entry: '@new' }), { status: 409 });
  const { root: linked } = await fixture(t);
  await symlink(join(root, '.content-tools'), join(linked, '.content-tools'));
  await assert.rejects(writeRecovery(await loadConfig(linked), save(writer, '@new')), /symbolic links/);
});

test('an authenticated recovery copy survives standalone server port changes', async t => {
  const { root } = await fixture(t), writer = randomUUID();
  const first = await startServer({ site: root });
  const response = await fetch(`${first.origin}/api/recovery?collection=events`, { method: 'POST', headers: { 'x-content-tools-token': first.token, 'content-type': 'application/json' }, body: JSON.stringify(save(writer, '@new', 'Across ports')) });
  assert.equal(response.status, 200);
  await first.close();
  const second = await startServer({ site: root }); t.after(() => second.close());
  assert.notEqual(first.origin, second.origin);
  const url = `${second.origin}/api/recovery?collection=events&entry=%40new`;
  assert.equal((await fetch(url)).status, 403);
  assert.equal((await fetch(url, { headers: { 'x-content-tools-token': second.token, origin: 'https://foreign.invalid' } })).status, 403);
  const restored = await (await fetch(url, { headers: { 'x-content-tools-token': second.token } })).json();
  assert.equal(restored.snapshot.form.title, 'Across ports');
});

test('a delayed recovery save captures its entry and discard follows an in-flight save', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let key = 'first', value = 'first bytes', finish;
  const actions = [];
  const store = { put: (at, saved) => { actions.push(['put', at, saved]); return new Promise(resolve => { finish = resolve; }); }, remove: async at => { actions.push(['remove', at]); }, get: async () => null };
  const recovery = createRecovery({ key: () => key, snapshot: () => value, store, show() {}, unavailable(error) { throw error; } });
  recovery.schedule(); key = 'second'; value = 'second bytes';
  t.mock.timers.tick(400); await Promise.resolve();
  assert.deepEqual(actions, [['put', 'first', 'first bytes']]);
  const removed = recovery.discard();
  assert.equal(actions.length, 1);
  finish(); await removed;
  assert.deepEqual(actions[1], ['remove', 'second']);
});
