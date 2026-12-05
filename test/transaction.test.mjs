import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readFile, readdir, rename, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, payload } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { removeRecord, saveRecord } from '../src/core/records.mjs';
import { addManufacturer } from '../src/core/product-actions.mjs';
import { withWriteStage } from '../src/core/transaction.mjs';

test('stage-path failures release the lock for saves, removals and product actions', async t => {
  const { root, settings } = await fixture(t, { products: true });
  await mkdir(join(root, '.content-tools'));
  await symlink('../src', join(root, '.content-tools/staging'), 'dir');
  for (const action of [
    () => saveRecord(settings, payload()),
    () => removeRecord(settings, { slug: 'test-event' }),
    async () => addManufacturer(await loadConfig(root, 'products'), { key: 'new', name: 'New' })
  ]) {
    await assert.rejects(action(), /symbolic links/);
    assert.equal(existsSync(join(root, '.content-tools/write.lock')), false);
  }
});

test('a cleanup failure still releases the lock and retains the unreachable scratch folder', async t => {
  const { root, settings } = await fixture(t);
  await assert.rejects(withWriteStage(settings, async () => {
    await rename(join(root, '.content-tools/staging'), join(root, '.content-tools/retained-staging'));
    await writeFile(join(root, '.content-tools/staging'), 'The parent changed during the operation.');
  }), { code: 'ENOTDIR' });
  assert.equal(existsSync(join(root, '.content-tools/write.lock')), false);
  assert.equal((await readdir(join(root, '.content-tools/retained-staging'))).length, 1);
});

test('an unfinished recovery keeps its lock and scratch data', async t => {
  const { root, settings } = await fixture(t);
  const failure = Object.assign(new Error('Recovery is required.'), { keepRecovery: true });
  await assert.rejects(withWriteStage(settings, async stage => {
    await writeFile(join(stage, 'backup'), 'Original content.');
    throw failure;
  }), error => error === failure);
  assert.equal(existsSync(join(root, '.content-tools/write.lock')), true);
  assert.equal((await readdir(join(root, '.content-tools/staging'))).length, 1);
});

async function siteFiles(root) {
  const found = {};
  for (const path of (await readdir(root, { recursive: true })).sort()) {
    if (path === 'node_modules' || path.startsWith('node_modules/')) continue;
    const file = join(root, path);
    found[path] = (await lstat(file)).isDirectory() ? 'directory' : createHash('sha256').update(await readFile(file)).digest('hex');
  }
  return found;
}

test('validation dry-runs with images create no site files or staging folders, including on failure', async t => {
  const { root, settings } = await fixture(t);
  const before = await siteFiles(root);
  const bytes = await readFile(new URL('../samples/image-1.png', import.meta.url));
  const input = payload({ images: [{ source: 'new', clientId: 'image', data: bytes.toString('base64'), alt: 'An image.' }], heroImage: 'image' });
  const result = await saveRecord(settings, structuredClone(input), { dryRun: true });
  assert.equal(result.valid, true);
  assert.equal(result.data.images.length, 1);
  assert.deepEqual(await siteFiles(root), before);
  input.images[0].alt = '';
  await assert.rejects(saveRecord(settings, input, { dryRun: true }), /alt text/);
  assert.deepEqual(await siteFiles(root), before);
});

test('validation reports required recovery without repairing the journal or taking a lock', async t => {
  const { root, settings } = await fixture(t);
  const stage = join(root, '.content-tools/staging/00000000-0000-4000-8000-000000000001');
  await mkdir(stage, { recursive: true });
  await writeFile(join(stage, 'journal.json'), JSON.stringify({ version: 1, collection: 'events', complete: false, steps: [] }));
  await writeFile(join(stage, 'backup'), 'Keep this recovery material.');
  await writeFile(join(root, '.content-tools/write.lock'), JSON.stringify({ pid: 2147483647 }));
  const before = await siteFiles(root);
  await assert.rejects(saveRecord(settings, payload(), { dryRun: true }), { status: 409 });
  assert.deepEqual(await siteFiles(root), before);
});
