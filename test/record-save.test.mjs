import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { fixture, existing, payload } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { hash } from '../src/core/files.mjs';
import { readRecord, saveRecord } from '../src/core/records.mjs';

test('missing and stale records are refused before invalid replacement content is inspected', async t => {
  const { root, settings } = await fixture(t);
  await assert.rejects(saveRecord(settings, payload({ originalSlug: 'gone', etag: 'missing', body: '![Invalid new image](/x.png)' })),
    { status: 409, message: 'This event was removed. Reload the list.' });
  const saved = await saveRecord(settings, payload());
  const before = await readFile(join(root, 'src/events/test-event.md'));
  await assert.rejects(saveRecord(settings, existing(saved, { etag: 'stale', body: '![Invalid new image](/x.png)', data: { ...saved.data, title: '' } })),
    { status: 409, message: 'This event changed after you opened it. Reload before saving.' });
  assert.deepEqual(await readFile(join(root, 'src/events/test-event.md')), before);
});

test('an unchanged save retains both its update date and its existing source report', async t => {
  const { root, settings } = await fixture(t);
  const saved = await saveRecord(settings, payload(), { now: new Date('2026-01-03T10:00Z'), sourceReport: { files: [{ name: 'first.md' }] } });
  const report = join(root, settings.sources, `${hash(saved.data.id).slice(0, 24)}.json`);
  const before = await readFile(report);
  const result = await saveRecord(settings, existing(saved), { now: new Date('2026-01-04T10:00Z'), sourceReport: { files: [{ name: 'replacement.md' }] } });
  assert.equal(result.etag, saved.etag);
  assert.equal(result.data.updated, saved.data.updated);
  assert.deepEqual(await readFile(report), before);
});

test('a concurrent edit after media staging is rechecked before record files are committed', async t => {
  const { root, settings } = await fixture(t);
  const saved = await saveRecord(settings, payload());
  const file = join(root, 'src/events/test-event.md');
  const external = `${await readFile(file, 'utf8')}\nA subsequent external edit.\n`;
  // The clock is read after media staging. Inject the external write there without adding a test hook to the writer.
  const now = new Date('2026-01-04T10:00Z');
  now.toISOString = () => { writeFileSync(file, external); return Date.prototype.toISOString.call(now); };
  await assert.rejects(saveRecord(settings, existing(saved, { body: 'This replacement must not be written.' }), { now }),
    { status: 409, message: 'The content changed during this save. Reload before saving.' });
  assert.equal(await readFile(file, 'utf8'), external);
});

test('validation does not stamp a new record as updated', async t => {
  const { root, settings } = await fixture(t);
  const result = await saveRecord(settings, payload(), { dryRun: true, now: new Date('2026-01-04T10:00Z') });
  assert.equal(result.valid, true);
  assert.equal(Object.hasOwn(result.data, 'updated'), false);
  await assert.rejects(readFile(join(root, 'src/events/test-event.md')), { code: 'ENOENT' });
});

test('product references and local documents are checked before the required image', async t => {
  const { root } = await fixture(t, { products: true });
  const settings = await loadConfig(root, 'products');
  const product = data => ({ data: { title: 'Product', slug: 'product', manufacturer: 'template-review', productType: 'template', status: 'current', shortDescription: 'Short copy.', ...data }, body: 'Product body.', images: [] });
  await assert.rejects(saveRecord(settings, product({ relatedProducts: ['missing-id'] })), { message: 'Choose existing related products other than this record.' });
  await assert.rejects(saveRecord(settings, product({ documents: [{ title: 'Missing document', url: '/assets/missing.pdf' }] })), { message: 'A linked local document does not exist.' });
  await assert.rejects(saveRecord(settings, product({})), { message: 'Add at least one product image.' });
  await assert.rejects(readRecord(settings, 'product'), { code: 'ENOENT' });
});

test('duplicate image identity is refused before a later image alt-text error', async t => {
  const { root, settings } = await fixture(t);
  const bytes = await readFile(new URL('../samples/image-1.png', import.meta.url));
  const saved = await saveRecord(settings, payload({ images: [{ source: 'new', clientId: 'image', data: bytes.toString('base64'), alt: 'An image.' }] }));
  const before = await readFile(join(root, 'src/events/test-event.md'));
  await assert.rejects(saveRecord(settings, existing(saved, { images: [saved.images[0], { ...saved.images[0], alt: '' }] })),
    { message: 'The same image was added twice.' });
  assert.deepEqual(await readFile(join(root, 'src/events/test-event.md')), before);
});

test('validation and staged raster output retain resized and auto-oriented dimensions', async t => {
  const { root, settings } = await fixture(t);
  for (const [slug, image, expected] of [
    ['large', sharp({ create: { width: 2300, height: 1700, channels: 3, background: '#276abc' } }).png(), [1600, 1183]],
    ['oriented', sharp({ create: { width: 3000, height: 1600, channels: 3, background: '#276abc' } }).jpeg().withMetadata({ orientation: 6 }), [853, 1600]]
  ]) {
    const bytes = await image.toBuffer();
    const input = payload({ data: { ...payload().data, slug }, images: [{ source: 'new', clientId: 'image', data: bytes.toString('base64'), alt: 'An image.' }] });
    const checked = await saveRecord(settings, structuredClone(input), { dryRun: true });
    const saved = await saveRecord(settings, input);
    for (const record of [checked, saved]) assert.deepEqual([record.data.images[0].width, record.data.images[0].height], expected);
    const rendered = await sharp(join(root, `src${saved.data.images[0].src}`)).metadata();
    assert.deepEqual([rendered.width, rendered.height], expected);
  }
});
