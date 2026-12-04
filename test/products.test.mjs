import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { fixture, existing, repo } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { saveRecord, readRecord, imageBytes, listRecords } from '../src/core/records.mjs';
import { addManufacturer, archiveProduct } from '../src/core/product-actions.mjs';
import { markdown } from '../src/core/files.mjs';
import { recoverInterruptedSave } from '../src/core/transaction.mjs';
import { startServer } from '../src/server.mjs';

const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#276abc' } }).png().toBuffer();
const upload = key => ({ source: 'new', clientId: key, name: key + '.png', data: png.toString('base64'), alt: `Image ${key}` });
const product = (slug, more = {}) => ({ data: { title: `Product ${slug}`, slug, manufacturer: 'template-review', productType: 'template', status: 'current', shortDescription: 'Short product copy.', highlights: 'First, with a comma\nSecond', ...more }, body: 'Full **product** description.', images: [upload('main'), upload('other')], heroImage: 'other' });

test('Products preserves its contract, registry keys, gallery identity, metadata and public addresses', async t => {
  const { root } = await fixture(t, { products: true }), settings = await loadConfig(root, 'products');
  const first = await saveRecord(settings, product('sample', { website: 'https://maker.test/', customMetadata: { keep: 'this' }, specifications: [{ label: 'Supplied size', value: '40' }] }));
  assert.equal(first.data.draft, true); assert.equal(first.data.contentType, 'product');
  assert.equal(first.data.date, undefined); assert.equal(first.data.description, undefined); assert.equal(first.data.introduction, undefined);
  assert.deepEqual(first.data.highlights, ['First, with a comma', 'Second']);
  const hero = first.data.images.find(image => image.id === first.data.heroImage);
  assert.equal(first.data.image, hero.src); assert.equal(first.data.cardImage, hero.card);
  assert.deepEqual(first.data.gallery, [{ image: first.data.images[0].src, alt: 'Image main' }]);
  const second = await saveRecord(settings, existing(first, { data: { ...first.data, draft: false, status: 'archived' }, images: [...first.images].reverse() }));
  assert.equal(second.data.id, first.data.id); assert.equal(second.data.heroImage, first.data.heroImage);
  assert.deepEqual(second.data.customMetadata, { keep: 'this' }); assert.deepEqual(second.data.specifications, first.data.specifications); assert.equal(second.data.draft, false);
  assert.equal((await saveRecord(settings, existing(second))).data.updated, second.data.updated);
  await assert.rejects(saveRecord(settings, existing(first)), /changed after/);
  await assert.rejects(saveRecord(settings, existing(second, { data: { ...second.data, slug: 'moved' } })), /public address/);
  for (const data of [{ manufacturer: 'unknown' }, { productType: 'unknown' }, { status: 'unknown' }, { website: 'javascript:alert(1)' }, { shortDescription: '' }, { highlights: [42] }, { specifications: { invalid: true } }, { relatedProducts: ['missing-id'] }, { documents: [{ title: 'Missing', url: '/assets/missing.pdf' }] }]) await assert.rejects(saveRecord(settings, product('invalid', data)));
  await assert.rejects(saveRecord(settings, { ...product('no-image'), images: [] }), /at least one/);
  assert.equal((await listRecords(settings)).length, 1);
});

test('Legacy products preserve single-image metadata or migrate configured numbered originals on save', async t => {
  const { root } = await fixture(t, { products: true });
  const config = JSON.parse(await readFile(join(root, 'content-tools.config.json')));
  config.collections.products = { legacyOriginals: 'src/product-originals', urlPrefix: '/catalogue/' };
  await writeFile(join(root, 'content-tools.config.json'), JSON.stringify(config));
  const settings = await loadConfig(root, 'products'), data = { ...product('legacy').data, id: 'legacy-id', example: false, image: '/old/detail.webp', imageAlt: 'Old hero', cardImage: '/old/card.webp', gallery: [{ image: '/old/2.webp', alt: 'Old gallery' }], custom: { keep: true }, permalink: '/existing/product/' };
  await writeFile(join(root, 'src/products/legacy.md'), markdown(data, 'Legacy Markdown body.'));
  let loaded = await readRecord(settings, 'legacy'); assert.equal(loaded.legacyImage, true); assert.equal(loaded.images.length, 0);
  loaded = await saveRecord(settings, existing(loaded));
  assert.equal(loaded.data.image, data.image); assert.deepEqual(loaded.data.gallery, data.gallery); assert.equal(loaded.url, '/existing/product/');
  await mkdir(join(root, 'src/product-originals/legacy'), { recursive: true });
  await writeFile(join(root, 'src/product-originals/legacy/01.png'), png); await writeFile(join(root, 'src/product-originals/legacy/02.png'), png);
  loaded = await readRecord(settings, 'legacy'); assert.equal(loaded.images.length, 2);
  assert.deepEqual(await imageBytes(settings, 'legacy', loaded.images[0].id), png);
  const textOnly = await saveRecord(settings, existing(loaded, { body: 'Text-only revision.' }));
  assert.equal(textOnly.data.images, undefined); assert.equal(textOnly.data.image, data.image); assert.deepEqual(textOnly.data.gallery, data.gallery);
  loaded = textOnly;
  const migrated = await saveRecord(settings, existing(loaded, { heroImage: loaded.images[1].id }));
  assert.equal(migrated.data.id, 'legacy-id'); assert.deepEqual(migrated.data.custom, { keep: true }); assert.equal(migrated.data.description, undefined);
  assert.equal(migrated.data.imageAlt, 'Old gallery'); assert.equal(migrated.images[0].alt, 'Old hero');
  assert.ok(migrated.images[0].original.startsWith('content-originals/products/'));
  assert.deepEqual(await imageBytes(settings, 'legacy', migrated.images[0].id), png);
  assert.deepEqual(await readFile(join(root, 'src/product-originals/legacy/01.png')), png);
});

test('Manufacturer additions and product removal use transactions and retain archived originals', async t => {
  const { root } = await fixture(t, { products: true }), settings = await loadConfig(root, 'products');
  const registry = await readFile(join(root, settings.manufacturers), 'utf8');
  await assert.rejects(addManufacturer(settings, { key: 'new-maker', name: 'New maker' }, { failAfter: 0 }), /Simulated/);
  assert.equal(await readFile(join(root, settings.manufacturers), 'utf8'), registry);
  await addManufacturer(settings, { key: 'new-maker', name: 'New maker' });
  await assert.rejects(addManufacturer(settings, { key: 'new-maker', name: 'Duplicate' }), /already registered/);
  await assert.rejects(addManufacturer(settings, { key: '../escape', name: 'Invalid' }), /slug/);
  const record = await saveRecord(settings, product('archive-me', { manufacturer: 'new-maker', draft: false }));
  await assert.rejects(archiveProduct(settings, { slug: record.slug, etag: 'stale' }), /changed after/);
  await assert.rejects(archiveProduct(settings, { slug: record.slug, etag: record.etag }, { failAfter: 2 }), /Simulated/);
  assert.equal((await readRecord(settings, record.slug)).etag, record.etag);
  assert.deepEqual(await imageBytes(settings, record.slug, record.images[0].id), png);
  const { archivedTo } = await archiveProduct(settings, { slug: record.slug, etag: record.etag });
  assert.equal((await listRecords(settings)).length, 0);
  assert.ok((await readFile(join(root, archivedTo, 'archive-me.md'), 'utf8')).includes('archive-me'));
  assert.equal((await readdir(join(root, archivedTo, 'originals'))).length, 2);
  assert.equal((await readdir(join(root, archivedTo, 'media'))).length, 4);
});

test('Products HTTP routes are authenticated, scoped and refresh registry choices without restarting', async t => {
  const { root } = await fixture(t, { products: true }), server = await startServer({ site: root, collection: 'products' }); t.after(server.close);
  const headers = { 'x-content-tools-token': server.token, 'content-type': 'application/json' };
  const post = (path, body, authenticated = true) => fetch(server.origin + path, { method: 'POST', headers: authenticated ? headers : { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post('/api/manufacturer', { key: 'new', name: 'Maker' }, false)).status, 403);
  assert.equal((await post('/api/manufacturer?collection=news', { key: 'new', name: 'Maker' })).status, 400);
  assert.equal((await post('/api/manufacturer', { key: 'new', name: 'Maker' })).status, 200);
  const meta = await (await fetch(server.origin + '/api/meta', { headers })).json();
  assert.equal(meta.fields.find(field => field.key === 'manufacturer').optionLabels.new, 'Maker');
  const saved = await post('/api/save', product('api-product', { manufacturer: 'new' })); assert.equal(saved.status, 200, await saved.clone().text());
  const record = await saved.json();
  assert.equal((await fetch(server.origin + '/api/records?collection=news', { headers }).then(r => r.json())).length, 0);
  assert.equal((await post('/api/archive', { slug: record.slug, etag: record.etag })).status, 200);
});

test('Products builds with standalone Eleventy: legacy undated pages, public filtering, galleries and sitemap; no product feed', async t => {
  const { root } = await fixture(t, { products: true }); const settings = await loadConfig(root, 'products');
  await saveRecord(settings, product('public', { draft: false, status: 'archived' }));
  await saveRecord(settings, product('draft'));
  await saveRecord(settings, product('scheduled', { draft: false, date: '2099-01-01T10:00Z' }));
  await saveRecord(settings, product('fictional', { draft: false, example: true }));
  await saveRecord(settings, product('unlisted', { draft: false, noindex: true }));
  await writeFile(join(root, 'src/products/old.md'), markdown({ ...product('old').data, image: '/legacy.webp' }, 'Legacy body.'));
  await writeFile(join(root, 'eleventy.config.mjs'), `import { contentPlugin, loadConfig } from '11ty-content-tools/eleventy'; const settings = await loadConfig(process.cwd(), 'products'); export default function(c) { c.addPlugin(contentPlugin, { settings, sitemap: true, preview: process.env.CONTENT_TOOLS_PREVIEW === '1' }); c.addPassthroughCopy({'src/assets':'assets'}); return { dir: { input: 'src', output: process.env.CONTENT_TOOLS_PREVIEW === '1' ? 'preview' : 'dist' }, templateFormats: ['md','njk','11ty.js'], markdownTemplateEngine: false }; }`);
  const build = preview => {
    const result = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs')], { cwd: root, encoding: 'utf8', env: { ...process.env, CONTENT_TOOLS_PREVIEW: preview ? '1' : '0' } });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  build(false);
  const html = await readFile(join(root, 'dist/products/public/index.html'), 'utf8');
  assert.match(html, /Fictional template manufacturer/); assert.match(html, /Full <strong>product<\/strong>/); assert.match(html, /Image other/); assert.match(html, /First, with a comma/);
  assert.match(await readFile(join(root, 'dist/products/old/index.html'), 'utf8'), /legacy.webp/);
  for (const slug of ['draft', 'scheduled', 'fictional']) await assert.rejects(readFile(join(root, `dist/products/${slug}/index.html`)), { code: 'ENOENT' });
  const sitemap = await readFile(join(root, 'dist/sitemap.xml'), 'utf8'); assert.match(sitemap, /\/products\/public\//); assert.match(sitemap, /\/products\/old\//); assert.doesNotMatch(sitemap, /draft|scheduled|fictional|unlisted/);
  const listing = await readFile(join(root, 'dist/products/index.html'), 'utf8'); assert.match(listing, /Product public/); assert.doesNotMatch(listing, /unlisted|fictional|scheduled/);
  await assert.rejects(readFile(join(root, 'dist/products/feed.xml')), { code: 'ENOENT' });
  build(true);
  assert.match(await readFile(join(root, 'preview/products/draft/index.html'), 'utf8'), /noindex, nofollow/);
  assert.doesNotMatch(await readFile(join(root, 'preview/sitemap.xml'), 'utf8'), /<url>/);
});

test('Product archive and registry journals recover after a process exits between commits', async t => {
  const { root } = await fixture(t, { products: true }), settings = await loadConfig(root, 'products');
  const registry = await readFile(join(root, settings.manufacturers), 'utf8');
  let child = spawnSync(process.execPath, [join(repo, 'test/fixtures/crash-product-action.mjs'), root, 'manufacturer', '0'], { encoding: 'utf8' });
  assert.equal(child.status, 67, child.stdout + child.stderr);
  await recoverInterruptedSave(settings);
  assert.equal(await readFile(join(root, settings.manufacturers), 'utf8'), registry);
  const record = await saveRecord(settings, product('recover-me'));
  child = spawnSync(process.execPath, [join(repo, 'test/fixtures/crash-product-action.mjs'), root, 'archive', '2'], { encoding: 'utf8' });
  assert.equal(child.status, 67, child.stdout + child.stderr);
  await recoverInterruptedSave(settings);
  assert.equal((await readRecord(settings, record.slug)).etag, record.etag);
  assert.deepEqual(await imageBytes(settings, record.slug, record.images[0].id), png);
  assert.deepEqual(await readdir(join(root, settings.archive)), []);
});
