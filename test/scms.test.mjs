import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { fixture, existing, payload } from './helpers.mjs';
import { apiVersion, describe, plan, read } from '../src/scms.mjs';

// What SCMS uses: the tools described, reads, and plans of writes that leave the site as it is, for SCMS to commit through its own journal.
const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#276abc' } }).png().toBuffer();
const upload = key => ({ source: 'new', clientId: key, name: `${key}.png`, data: png.toString('base64'), alt: `Image ${key}` });
// What a host that commits the plan does with it: the files as they would be after, and the files that go.
// A file that goes leaves its folder, which goes too when nothing else is in it (a plan names files, not folders).
async function apply(root, writes) {
  for (const { path, after } of writes) {
    const file = join(root, path);
    if (after === null) { await rm(file, { force: true }); continue; }
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, after);
  }
  for (const { path, after } of writes.filter(write => write.after === null)) {
    for (let folder = dirname(join(root, path)); folder !== root; folder = dirname(folder)) {
      const names = await readdir(folder).catch(() => null);
      if (names?.length) break;
      if (names) await rmdir(folder);
    }
  }
}
// The entry the tests use, with fields of its own data and the rest of the request as it is.
const entry = (data = {}, extra = {}) => { const base = payload(); return { ...base, data: { ...base.data, ...data }, ...extra }; };
const save = (collection, body) => ({ op: 'save', collection, body });
const noLock = root => assert.equal(existsSync(join(root, '.content-tools/write.lock')), false, 'a plan takes no lock');

test('the site is described by its tools, with the words SCMS uses for them', async t => {
  const { root } = await fixture(t, { editorial: true, products: true });
  const described = await describe(root);
  assert.equal(described.apiVersion, apiVersion);
  assert.deepEqual(described.tools.map(tool => [tool.key, tool.label, tool.singular, tool.newLabel, tool.urlPrefix]), [
    ['events', 'Events', 'event', 'New event', '/events/'], ['news', 'Basic News', 'news item', 'New news item', '/news/'], ['blog', 'Blog', 'blog post', 'New blog post', '/blog/'], ['products', 'Products', 'product', 'New product', '/products/'], ['members', 'Members', 'member', 'New member', '/members/']]);
  assert.ok(described.tools.every(tool => tool.maxImages > 0));
});

test('reads answer as the package\'s own server does, and an operation that is not one is refused', async t => {
  const { root } = await fixture(t);
  const slugs = async () => (await read(root, { op: 'records', collection: 'events' })).map(item => item.slug);
  assert.deepEqual(await slugs(), ['template-review'], 'the entry the fixture has');
  const meta = await read(root, { op: 'meta', collection: 'events' });
  assert.deepEqual([meta.collection, meta.singular, meta.productActions], ['events', 'event', false]);
  assert.ok(meta.fields.some(field => field.key === 'body' && field.type === 'markdown'));
  await assert.rejects(read(root, { op: 'nope', collection: 'events' }), { status: 404 });
  await assert.rejects(plan(root, { op: 'nope', collection: 'events' }), { status: 404 });
  await assert.rejects(read(root, { op: 'meta', collection: 'nothing' }), /Choose events/);
});

test('a save is planned as the entry\'s file, and the site is left as it is until the plan is applied', async t => {
  const { root } = await fixture(t);
  const planned = await plan(root, save('events', entry({ draft: true })));
  assert.deepEqual([planned.result.slug, planned.result.url, planned.result.data.title], ['test-event', '/events/test-event/', 'Test event']);
  assert.deepEqual(planned.writes.map(write => [write.path, write.before, typeof write.after]), [['src/events/test-event.md', null, 'string']]);
  assert.match(planned.writes[0].after, /^---\n[\s\S]*title: Test event[\s\S]*---\n\nTest \*\*event\*\* content\.\n$/);
  assert.equal(existsSync(join(root, 'src/events/test-event.md')), false, 'nothing is written');
  noLock(root);
  assert.deepEqual((await read(root, { op: 'records', collection: 'events' })).map(item => item.slug), ['template-review'], 'nothing was added');
  // The result is what saving would answer: the same record, as read from the text that would be written.
  await apply(root, planned.writes);
  const saved = await read(root, { op: 'record', collection: 'events', slug: 'test-event' });
  assert.equal(saved.etag, planned.result.etag);
  assert.equal(saved.body, planned.result.body);
});

test('an edit, an unchanged save, a stale save and a new address are planned', async t => {
  const { root } = await fixture(t);
  await apply(root, (await plan(root, save('events', entry({ draft: true })))).writes);
  const record = await read(root, { op: 'record', collection: 'events', slug: 'test-event' });
  // An edit changes the one file: what it holds now, and what it would hold.
  const edit = await plan(root, save('events', existing(record, { data: { ...record.data, title: 'Renamed event' } })));
  assert.deepEqual(edit.writes.map(write => write.path), ['src/events/test-event.md']);
  assert.equal(edit.writes[0].before, await readFile(join(root, 'src/events/test-event.md'), 'utf8'));
  assert.match(edit.writes[0].after, /title: Renamed event/);
  // Nothing changed is nothing to write.
  assert.deepEqual((await plan(root, save('events', existing(record)))).writes, []);
  // A save of what was changed since is refused, in words.
  await assert.rejects(plan(root, save('events', existing(record, { etag: 'stale' }))), { status: 409, message: /changed after you opened it/ });
  // A draft that is given another address moves: the new file, and the old one goes.
  const moved = await plan(root, save('events', existing(record, { data: { ...record.data, slug: 'moved-event' } })));
  assert.deepEqual(moved.writes.map(write => [write.path, write.before === null, write.after === null]), [['src/events/moved-event.md', true, false], ['src/events/test-event.md', false, true]]);
  // The text of an entry does not take an image.
  await assert.rejects(plan(root, save('events', existing(record, { body: 'Text ![a](/x.png)' }))), /Images are not added in the text/);
  noLock(root);
});

test('the images of a save are planned as bytes, with the paths they would have, and are read back once applied', async t => {
  const { root } = await fixture(t);
  const planned = await plan(root, save('events', entry({ draft: true, slug: 'with-pictures', title: 'With pictures' }, { images: [upload('first')], heroImage: 'first' })));
  const text = planned.writes.filter(write => typeof write.after === 'string');
  const images = planned.writes.filter(write => typeof write.after !== 'string');
  assert.deepEqual(text.map(write => write.path), ['src/events/with-pictures.md']);
  assert.ok(images.length >= 2, 'the original and the rendered sizes');
  assert.ok(images.every(write => write.after instanceof Uint8Array && write.after.length > 0 && write.before === null));
  assert.ok(images.some(write => write.path.startsWith('content-originals/events/')) && images.some(write => write.path.startsWith('src/assets/images/events/')));
  assert.equal(existsSync(join(root, 'content-originals')), false, 'no image is written by planning');
  assert.equal(existsSync(join(root, '.content-tools/staging')) && (await import('node:fs/promises').then(fs => fs.readdir(join(root, '.content-tools/staging')))).length > 0, false, 'the stage is cleaned up');
  await apply(root, planned.writes);
  const record = await read(root, { op: 'record', collection: 'events', slug: 'with-pictures' });
  assert.equal(record.images.length, 1);
  const { bytes } = await read(root, { op: 'image', collection: 'events', slug: 'with-pictures', id: record.images[0].id, variant: 'original' });
  assert.ok(bytes.length > 0);
});

test('a product is archived and restored by plans: the files that go, the archive that comes, and back', async t => {
  const { root } = await fixture(t, { products: true });
  const body = { data: { title: 'Product alpha', slug: 'alpha', manufacturer: 'template-review', productType: 'template', status: 'current', shortDescription: 'Short product copy.', highlights: 'First\nSecond' }, body: 'Body.', images: [upload('main')], heroImage: 'main' };
  await apply(root, (await plan(root, save('products', body))).writes);
  const record = await read(root, { op: 'record', collection: 'products', slug: 'alpha' });
  assert.deepEqual(await read(root, { op: 'archives', collection: 'products' }), []);
  const archive = await plan(root, { op: 'archive', collection: 'products', body: { slug: 'alpha', etag: record.etag } });
  const goes = archive.writes.filter(write => write.after === null), comes = archive.writes.filter(write => write.before === null);
  assert.ok(goes.some(write => write.path === 'src/products/alpha.md'), 'the entry goes');
  assert.ok(goes.length > 3 && goes.every(write => write.before !== null), 'with its images');
  assert.ok(comes.some(write => /^content-archive\/products\/[a-f0-9-]{36}\/manifest\.json$/.test(write.path)), 'the archive comes with its manifest');
  assert.equal(existsSync(join(root, 'src/products/alpha.md')), true, 'planning removes nothing');
  await apply(root, archive.writes);
  assert.equal(existsSync(join(root, 'src/products/alpha.md')), false);
  const [listed] = await read(root, { op: 'archives', collection: 'products' });
  assert.equal(listed.slug, 'alpha');
  const restore = await plan(root, { op: 'restore', collection: 'products', body: { archiveId: listed.archiveId } });
  assert.deepEqual(restore.result.slug, 'alpha');
  assert.ok(restore.writes.some(write => write.path === 'src/products/alpha.md' && write.before === null));
  await apply(root, restore.writes);
  const back = await read(root, { op: 'record', collection: 'products', slug: 'alpha' });
  assert.equal(back.etag, record.etag, 'the entry is as it was');
  assert.deepEqual(await read(root, { op: 'archives', collection: 'products' }), []);
  noLock(root);
});

// ---- the entries of every tool, and where they are ----
import { entries, moveToolEntries } from '../src/scms.mjs';

// A site as the installer leaves it: each tool's data file gives its entries the address /<tool>/<name>/.
const functions = { news: 'newsData', events: 'eventData', blog: 'blogData', products: 'productData' }, layouts = { news: 'news', events: 'event', blog: 'blog', products: 'products' };
async function installed(root, tools) {
  for (const tool of tools) {
    await mkdir(join(root, 'src', tool), { recursive: true });
    await writeFile(join(root, 'src', tool, `${tool}.11tydata.js`), `import { ${functions[tool]} } from '11ty-content-tools/eleventy';\nexport default ${functions[tool]}({ layout: 'content-tools/${layouts[tool]}.njk', urlPrefix: '/${tool}/' });\n`);
  }
}

test('the entries of every set-up tool are listed with their status and address, newest first, and a long list says so', async t => {
  const { root } = await fixture(t, { editorial: true, products: true });
  await installed(root, ['events', 'news', 'blog', 'products']);
  await apply(root, (await plan(root, save('events', entry({ draft: false, slug: 'later', title: 'Later', starts: '2028-01-01T10:00', ends: '2028-01-01T11:00' })))).writes);
  await apply(root, (await plan(root, save('events', entry({ draft: true, slug: 'sooner', title: 'Sooner', starts: '2027-03-01T10:00', ends: '2027-03-01T11:00' })))).writes);
  const { tools } = await entries(root);
  assert.deepEqual(tools.map(tool => [tool.tool, tool.label, tool.entriesAt, tool.capped]), [['events', 'Events', '/events/', false], ['news', 'Basic News', '/news/', false], ['blog', 'Blog', '/blog/', false], ['products', 'Products', '/products/', false]]);
  const events = tools[0];
  assert.deepEqual(events.entries.map(item => [item.slug, item.status, item.url, item.path, item.key]).slice(0, 2), [
    ['later', 'published', '/events/later/', 'src/events/later.md', 'entry:events:later'], ['sooner', 'draft', '/events/sooner/', 'src/events/sooner.md', 'entry:events:sooner']]);
  assert.equal(events.total, events.entries.length);
  assert.ok(events.entries[0].date.startsWith('2028-01-01'), 'an event is in order by when it starts');
  const capped = (await entries(root, { limit: 1 })).tools[0];
  assert.deepEqual([capped.entries.length, capped.total, capped.capped], [1, events.total, true]);
});

test('a tool whose data file is not the installer\'s lists its entries with no address, and one that is not set up is not listed', async t => {
  const { root } = await fixture(t, { editorial: true });
  await installed(root, ['news', 'blog']);
  await writeFile(join(root, 'src/events/events.11tydata.js'), "export default { layout: 'mine.njk' };\n");
  await rm(join(root, 'src/blog/blog.11tydata.js'));
  const { tools } = await entries(root);
  assert.deepEqual(tools.map(tool => tool.tool), ['events', 'news']);
  assert.equal(tools[0].entriesAt, '');
  assert.ok(tools[0].entries.length > 0 && tools[0].entries.every(item => item.url === ''));
  // The settings can say where they are: then the list has the addresses, and the tool still says its data file is not the installer's.
  const settings = JSON.parse(await readFile(join(root, 'content-tools.config.json'), 'utf8'));
  await writeFile(join(root, 'content-tools.config.json'), JSON.stringify({ ...settings, collections: { ...settings.collections, events: { ...settings.collections?.events, urlPrefix: '/whats-on/' } } }));
  const set = (await entries(root)).tools[0];
  assert.equal(set.entriesAt, '');
  assert.ok(set.entries.every(item => item.url === `/whats-on/${item.slug}/`));
});

test('entries are put under the page that lists them in the data file and in the settings, only when they were under the page, and refused for an address they can not have', async t => {
  const { root } = await fixture(t);
  await installed(root, ['events']);
  const moved = await moveToolEntries(root, 'events', '/whats-on/');
  assert.equal(moved.ok, true);
  assert.deepEqual(moved.writes.map(write => write.path), ['src/events/events.11tydata.js', 'content-tools.config.json']);
  assert.match(moved.writes[0].after, /urlPrefix: '\/whats-on\/'/);
  assert.equal(JSON.parse(moved.writes[1].after).collections.events.urlPrefix, '/whats-on/');
  assert.match(moved.summary[0], /^Put the Events entries under \/whats-on\/: they will be at \/whats-on\/<name>\/\. This changes src\/events\/events\.11tydata\.js and content-tools\.config\.json\. \d+ entr/);
  assert.equal((await entries(root)).tools[0].entriesAt, '/events/', 'nothing is written by asking');
  await apply(root, moved.writes);
  assert.equal((await entries(root)).tools[0].entriesAt, '/whats-on/');
  assert.ok((await entries(root)).tools[0].entries.every(item => item.url.startsWith('/whats-on/')));
  // A page that moves takes them only if they were under it.
  assert.deepEqual((await moveToolEntries(root, 'events', '/else/', '/not-here/')).writes, []);
  const follow = await moveToolEntries(root, 'events', '/else/', '/whats-on/');
  assert.match(follow.summary[0], /^Move the Events entries with the page: \/whats-on\/<name>\/ becomes \/else\/<name>\/\./);
  assert.deepEqual((await moveToolEntries(root, 'events', '/whats-on/')).writes, [], 'already there');
  const bad = await moveToolEntries(root, 'events', '/a b/');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /can not hold them/);
  // A data file of the person's own is left alone, and said.
  await writeFile(join(root, 'src/events/events.11tydata.js'), "export default { permalink: '/mine/{{ page.fileSlug }}/' };\n");
  const own = await moveToolEntries(root, 'events', '/else/');
  assert.deepEqual(own.writes, []);
  assert.match(own.summary[0], /sets its own addresses, so the Events entries stay where it puts them/);
});

test('an entry is removed with its images, its sizes and its report, by a plan, and nothing else goes', async t => {
  const { root } = await fixture(t);
  await apply(root, (await plan(root, save('events', entry({ draft: true, slug: 'with-pictures', title: 'With pictures' }, { images: [upload('first')], heroImage: 'first' })))).writes);
  await apply(root, (await plan(root, save('events', entry({ draft: true, slug: 'other', title: 'Other' })))).writes);
  const record = await read(root, { op: 'record', collection: 'events', slug: 'with-pictures' });
  const removed = await plan(root, { op: 'remove', collection: 'events', body: { slug: 'with-pictures', etag: record.etag } });
  assert.deepEqual([removed.result.slug, removed.result.removed >= 3], ['with-pictures', true]);
  assert.ok(removed.writes.length >= 4 && removed.writes.every(write => write.after === null && write.before !== null), 'the files go, and each says what it held');
  const paths = removed.writes.map(write => write.path);
  assert.ok(paths.includes('src/events/with-pictures.md'));
  assert.ok(paths.some(path => path.startsWith('content-originals/events/')) && paths.some(path => path.startsWith('src/assets/images/events/')), 'the originals and the sizes');
  assert.ok(removed.writes.some(write => write.before instanceof Uint8Array), 'an image is given as its bytes, so it can be put back');
  assert.ok(!paths.includes('src/events/other.md'), 'another entry stays');
  assert.equal(existsSync(join(root, 'src/events/with-pictures.md')), true, 'planning removes nothing');
  await apply(root, removed.writes);
  assert.deepEqual((await read(root, { op: 'records', collection: 'events' })).map(item => item.slug).sort(), ['other', 'template-review']);
  assert.equal(existsSync(join(root, 'content-originals')), false);
  // What changed since it was read is not removed, and an entry that is not there is said.
  await assert.rejects(plan(root, { op: 'remove', collection: 'events', body: { slug: 'other', etag: 'stale' } }), { status: 409, message: /changed after you opened it/ });
  await assert.rejects(plan(root, { op: 'remove', collection: 'events', body: { slug: 'with-pictures' } }), { status: 409, message: /removed already/ });
});
