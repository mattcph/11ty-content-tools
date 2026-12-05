import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, symlink, writeFile } from 'node:fs/promises';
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
