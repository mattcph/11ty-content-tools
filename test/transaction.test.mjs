import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readFile, readdir, rename, symlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture, payload } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { removeRecord, saveRecord } from '../src/core/records.mjs';
import { addManufacturer } from '../src/core/product-actions.mjs';
import { commit, recoverInterruptedSave, withWriteStage } from '../src/core/transaction.mjs';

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

for (const kind of ['file', 'new-file', 'directory']) {
  test(`rollback preserves a subsequent external edit to a ${kind} and retains the original backup`, async t => {
    const { settings } = await fixture(t);
    const root = settings.root;
    const target = join(root, kind === 'directory' ? 'src/assets/images/events/0123456789abcdef01234567' : 'src/events/changed.md');
    const at = folder => kind === 'directory' ? join(folder, 'image.bin') : folder;
    if (kind === 'directory') await mkdir(target, { recursive: true });
    if (kind !== 'new-file') await writeFile(at(target), 'Original bytes.');
    const failure = await withWriteStage(settings, async stage => {
      const source = join(stage, 'new');
      if (kind === 'directory') await mkdir(source);
      await writeFile(at(source), 'Planned replacement.');
      await commit(settings, [{ from: source, to: target }], stage, {
        failAfter: 0, onStep: () => writeFile(at(target), 'A newer external edit.')
      });
    }).then(() => assert.fail('the simulated interruption must fail'), error => error);
    assert.equal(await readFile(at(target), 'utf8'), 'A newer external edit.');
    assert.equal(failure.keepRecovery, true);
    assert.equal(failure.status, 409);
    assert.match(failure.message, /preserv|recover/i);
    const [stageName] = await readdir(join(root, '.content-tools/staging'));
    const stage = join(root, '.content-tools/staging', stageName);
    const journal = JSON.parse(await readFile(join(stage, 'journal.json'), 'utf8'));
    assert.equal(journal.version, 2);
    if (kind !== 'new-file') assert.equal(await readFile(at(join(root, journal.steps[0].previous)), 'utf8'), 'Original bytes.');
    assert.equal(existsSync(join(root, '.content-tools/write.lock')), true);
  });
}

test('crash recovery preserves a newer image and retains its pre-save original', async t => {
  const { root, settings } = await fixture(t);
  const bytes = await readFile(new URL('../samples/image-1.png', import.meta.url));
  const record = await saveRecord(settings, payload({ images: [{ source: 'new', clientId: 'image', data: bytes.toString('base64'), alt: 'An image.' }], heroImage: 'image' }));
  const crashed = spawnSync(process.execPath, [fileURLToPath(new URL('./fixtures/crash-save.mjs', import.meta.url)), root], { encoding: 'utf8' });
  assert.equal(crashed.status, 67, crashed.stderr);
  const image = record.data.images[0].original;
  await writeFile(join(root, image), 'A newer external image.');
  await assert.rejects(recoverInterruptedSave(settings), { status: 409 });
  assert.equal(await readFile(join(root, image), 'utf8'), 'A newer external image.');
  const [stageName] = await readdir(join(root, '.content-tools/staging'));
  const journal = JSON.parse(await readFile(join(root, '.content-tools/staging', stageName, 'journal.json'), 'utf8'));
  const original = journal.steps.find(step => image.startsWith(`${step.to}/`));
  assert.deepEqual(await readFile(join(root, original.previous, basename(image))), bytes);
});

test('an unfinished legacy journal requires manual recovery and cannot overwrite a newer edit', async t => {
  const { root, settings } = await fixture(t);
  const prefix = '.content-tools/staging/00000000-0000-4000-8000-000000000001';
  await mkdir(join(root, prefix), { recursive: true });
  await writeFile(join(root, 'src/events/old.md'), 'A newer external edit.');
  await writeFile(join(root, prefix, 'backup-0'), 'Original bytes.');
  await writeFile(join(root, prefix, 'journal.json'), JSON.stringify({ version: 1, collection: 'events', complete: false,
    steps: [{ to: 'src/events/old.md', from: `${prefix}/new.md`, previous: `${prefix}/backup-0`, hadPrevious: true }] }));
  await writeFile(join(root, '.content-tools/write.lock'), JSON.stringify({ pid: 2147483647 }));
  const before = await siteFiles(root);
  await assert.rejects(recoverInterruptedSave(settings), { status: 409, message: /older journal|legacy journal/ });
  assert.deepEqual(await siteFiles(root), before);
});

test('a later target changed before its commit is preserved while earlier steps roll back', async t => {
  const { settings } = await fixture(t);
  const root = settings.root, first = join(root, 'src/events/first.md'), later = join(root, 'src/events/later.md');
  await writeFile(first, 'Original first file.');
  await assert.rejects(withWriteStage(settings, async stage => {
    const one = join(stage, 'one'), two = join(stage, 'two');
    await writeFile(one, 'Replacement first file.');
    await writeFile(two, 'External bytes identical to the plan.');
    await commit(settings, [{ from: one, to: first }, { from: two, to: later }], stage, {
      onStep: index => index === 0 ? writeFile(later, 'External bytes identical to the plan.') : undefined
    });
  }), { status: 409, message: /changed during this save/ });
  assert.equal(await readFile(first, 'utf8'), 'Original first file.');
  assert.equal(await readFile(later, 'utf8'), 'External bytes identical to the plan.');
  assert.equal(existsSync(join(root, '.content-tools/write.lock')), false);
});

test('malformed journal shapes and paths are refused before any recovery file changes', async t => {
  const { root, settings } = await fixture(t);
  const prefix = '.content-tools/staging/00000000-0000-4000-8000-000000000001';
  await mkdir(join(root, prefix), { recursive: true });
  await writeFile(join(root, 'src/events/old.md'), 'A newer external edit.');
  await writeFile(join(root, prefix, 'backup-0'), 'Original bytes.');
  await writeFile(join(root, '.content-tools/write.lock'), JSON.stringify({ pid: 2147483647 }));
  const base = { version: 2, complete: false, collection: 'events', steps: [{ to: 'src/events/old.md', from: `${prefix}/new.md`, previous: `${prefix}/backup-0`, before: `file:${'a'.repeat(64)}`, after: `file:${'b'.repeat(64)}` }] };
  for (const change of [
    journal => { journal.version = 3; },
    journal => { journal.complete = 'false'; },
    journal => { journal.steps[0].before = 'unknown'; },
    journal => { journal.steps[0].previous = `${prefix}/../backup-0`; },
    journal => { journal.steps[0].from = 'src/events/unrelated.md'; },
    journal => { journal.steps[0].to = 'src/events/../../unrelated.md'; },
    journal => { journal.steps[0].to = 'package.json'; }
  ]) {
    const journal = structuredClone(base);
    change(journal);
    await writeFile(join(root, prefix, 'journal.json'), JSON.stringify(journal));
    const before = await siteFiles(root);
    await assert.rejects(recoverInterruptedSave(settings), { status: 409, message: /journal.*manual recovery|unexpected path/ });
    assert.deepEqual(await siteFiles(root), before);
  }
});

test('completed legacy journals can be cleaned without rolling back committed content', async t => {
  const { root, settings } = await fixture(t);
  const stage = join(root, '.content-tools/staging/00000000-0000-4000-8000-000000000001');
  await mkdir(stage, { recursive: true });
  await writeFile(join(stage, 'journal.json'), JSON.stringify({ version: 1, complete: true, collection: 'events', steps: [] }));
  await writeFile(join(stage, 'backup-0'), 'An obsolete backup.');
  await writeFile(join(root, 'src/events/old.md'), 'Committed content.');
  await writeFile(join(root, '.content-tools/write.lock'), JSON.stringify({ pid: 2147483647 }));
  await recoverInterruptedSave(settings);
  assert.equal(await readFile(join(root, 'src/events/old.md'), 'utf8'), 'Committed content.');
  assert.equal(existsSync(stage), false);
  assert.equal(existsSync(join(root, '.content-tools/write.lock')), false);
});
