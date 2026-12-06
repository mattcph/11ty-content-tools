import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { fixture, existing, payload } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { saveRecord } from '../src/core/records.mjs';
import { plan } from '../src/scms.mjs';

const png = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#276abc' } }).png().toBuffer();
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10"/></svg>');
const upload = (bytes, name) => ({ source: 'new', clientId: 'main', name, data: bytes.toString('base64'), alt: 'Main image' });
const customMetadata = { nullable: null, nested: { labels: ['one', 'two'] } };

// Compare the two public authoring paths by their returned record and every persistent file, including image bytes.
async function snapshot(root, folder = '') {
  const files = {};
  for (const item of await readdir(join(root, folder), { withFileTypes: true })) {
    if (!folder && ['node_modules', '.content-tools'].includes(item.name)) continue;
    const path = folder ? `${folder}/${item.name}` : item.name;
    if (item.isDirectory()) Object.assign(files, await snapshot(root, path));
    else files[path] = (await readFile(join(root, path))).toString('hex');
  }
  return files;
}

const cases = {
  events: () => payload({ data: { ...payload().data, draft: true, customMetadata }, images: [upload(png, 'main.png')], heroImage: 'main' }),
  news: () => ({ data: { title: 'News', slug: 'news', draft: true, date: '2026-01-01T10:00', timezone: 'Europe/Copenhagen', introduction: 'Short introduction.', customMetadata }, body: 'News body.', images: [upload(png, 'main.png')], heroImage: 'main' }),
  blog: () => ({ data: { title: 'Blog', slug: 'blog', draft: true, date: '2026-01-01T10:00', timezone: 'Europe/Copenhagen', introduction: 'Short introduction.', author: 'An author', categories: ['Audio', 'Protocols'], relatedPosts: true, customMetadata }, body: 'Blog body.', images: [upload(png, 'main.png')], heroImage: 'main' }),
  products: () => ({ data: { title: 'Product', slug: 'product', draft: true, manufacturer: 'template-review', productType: 'template', status: 'current', shortDescription: 'Short copy.', customMetadata }, body: 'Product body.', images: [upload(png, 'main.png')], heroImage: 'main' }),
  members: () => ({ data: { title: 'Member', slug: 'member', draft: true, level: 'full-a', shortDescription: 'Short copy.', customMetadata }, body: 'Member body.', images: [upload(svg, 'logo.svg')], heroImage: 'main' })
};

for (const [collection, input] of Object.entries(cases)) {
  test(`${collection}: an embedded save plan and a standalone commit have the same record, metadata and media`, async t => {
    const { root } = await fixture(t, { editorial: true, products: true, members: true });
    const settings = await loadConfig(root, collection);
    const saved = await saveRecord(settings, input(), { now: new Date('2026-01-03T10:00:00Z') });
    const edit = existing(saved, { data: { ...saved.data, title: 'Edited title' }, body: 'Edited **body**.' });
    const before = await snapshot(root);
    const planned = await plan(root, { op: 'save', collection, body: structuredClone(edit) });
    assert.deepEqual(await snapshot(root), before, 'planning leaves every persistent file unchanged');
    assert.deepEqual(planned.result.data.customMetadata, customMetadata);

    const expected = { ...before };
    for (const write of planned.writes) {
      assert.equal(write.before === null ? undefined : Buffer.from(write.before).toString('hex'), before[write.path], write.path);
      if (write.after === null) delete expected[write.path];
      else expected[write.path] = Buffer.from(write.after).toString('hex');
    }
    const committed = await saveRecord(settings, structuredClone(edit), { now: new Date(planned.result.data.updated) });
    assert.deepEqual(committed, planned.result, 'both adapters return the same record');
    assert.deepEqual(await snapshot(root), expected, 'standalone writes exactly the planned bytes');
    assert.deepEqual(committed.data.images.map(image => image.id), saved.data.images.map(image => image.id));
    assert.equal(committed.data.heroImage, saved.data.heroImage);

    if (collection === 'members') {
      for (const field of ['date', 'timezone', 'author', 'introduction']) assert.equal(Object.hasOwn(committed.data, field), false, field);
      assert.deepEqual(committed.data.tags, ['members']);
      const logo = committed.data.images[0];
      assert.equal(logo.card, logo.src);
      assert.deepEqual(await readFile(join(root, logo.original)), svg);
    }
    const after = await snapshot(root);
    await assert.rejects(plan(root, { op: 'save', collection, body: edit }), { status: 409 });
    assert.deepEqual(await snapshot(root), after, 'a stale request cannot change files');
  });
}
