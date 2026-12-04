import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fixture, payload, existing } from './helpers.mjs';
import { readRecord, saveRecord } from '../src/core/records.mjs';
import { sitePath, parseMarkdown } from '../src/core/files.mjs';
import { timestamp, isPublic } from '../src/core/dates.mjs';
import { fieldsFor, normalizeEvent } from '../src/events.mjs';
import { recoverInterruptedSave } from '../src/core/transaction.mjs';
import { loadConfig } from '../src/core/config.mjs';

test('local dates resolve in the event timezone, including DST gaps and repeated times', () => {
  assert.equal(timestamp('2027-02-01T10:00', 'Europe/Copenhagen'), '2027-02-01T10:00:00+01:00');
  assert.equal(timestamp('2027-07-01T10:00', 'Europe/Copenhagen'), '2027-07-01T10:00:00+02:00');
  assert.throws(() => timestamp('2027-03-28T02:30', 'Europe/Copenhagen'), /does not exist/);
  assert.throws(() => timestamp('2027-02-30T10:00:00+01:00', 'Europe/Copenhagen'), /invalid/);
  let choices;
  try { timestamp('2027-10-31T02:30', 'Europe/Copenhagen', 'starts'); } catch (e) { choices = e.fields.starts; }
  assert.equal(choices.length, 2);
  assert.equal(timestamp('2027-10-31T02:30', 'Europe/Copenhagen', 'starts', choices[1]), '2027-10-31T02:30:00+01:00');
});
test('future event starts do not hide an already published event; drafts and scheduled publication do', () => {
  const now = Date.parse('2026-12-03T12:00Z');
  assert.equal(isPublic({ date: '2026-01-01', starts: '2027-02-01T10:00Z' }, now), true);
  assert.equal(isPublic({ date: '2027-01-01' }, now), false);
  for (const data of [{ draft: true }, { example: true }, { contentStatus: 'placeholder' }, { date: 'bad' }]) assert.equal(isPublic(data, now), false);
});
test('sites can add fields while the required event contract is kept', () => {
  const fields = fieldsFor([{ key: 'venueType', type: 'select', label: 'Venue type', options: ['Online','In person'], required: true }]);
  assert.throws(() => normalizeEvent(payload().data, 'Body', { fields }), /Venue type is required/);
  assert.throws(() => fieldsFor([{ key: 'title', required: false }]), /Invalid definition/);
  assert.throws(() => fieldsFor([{ key: '__proto__', type: 'text' }]), /Invalid custom/);
});
test('saving writes native Markdown and round-trips unknown data, IDs and timezone offsets', async t => {
  const { root, settings } = await fixture(t);
  const p = payload(); p.data.customData = { approvedBy: 'An editor', flags: [1,2] };
  const saved = await saveRecord(settings, p);
  const read = await readRecord(settings, saved.slug);
  assert.deepEqual(read.data.customData, p.data.customData);
  assert.equal(read.data.starts, '2027-02-01T10:00:00+01:00');
  assert.equal(read.form.starts, '2027-02-01T10:00');
  assert.deepEqual(read.data.tags, ['events','audio']);
  assert.equal(parseMarkdown(await readFile(join(root, 'src/events/test-event.md'), 'utf8')).body.trim(), p.body);
  const next = await saveRecord(settings, existing(read, { body: 'Changed content.' }));
  assert.equal(next.data.id, saved.data.id);
  assert.deepEqual(next.data.customData, p.data.customData);
});
test('stale saves, duplicate slugs and public address changes are refused without overwriting content', async t => {
  const { root, settings } = await fixture(t);
  const saved = await saveRecord(settings, payload());
  await assert.rejects(saveRecord(settings, payload()), { status: 409 });
  await assert.rejects(saveRecord(settings, existing(saved, { data: { ...saved.data, slug: 'changed-address' } })), /Keep the slug/);
  const path = join(root, 'src/events/test-event.md'); await writeFile(path, (await readFile(path, 'utf8')) + '\nExternal edit.');
  await assert.rejects(saveRecord(settings, existing(saved)), { status: 409 });
  assert.match(await readFile(path, 'utf8'), /External edit/);
});
test('saving unchanged content preserves the real update date', async t => {
  const { root, settings } = await fixture(t);
  const saved = await saveRecord(settings, payload(), { now: new Date('2026-01-03T10:00Z') });
  const before = await readFile(join(root,'src/events/test-event.md'),'utf8');
  const next = await saveRecord(settings, existing(saved), { now: new Date('2026-01-04T10:00Z') });
  assert.equal(next.data.updated,saved.data.updated);
  assert.equal(await readFile(join(root,'src/events/test-event.md'),'utf8'),before);
});
test('new API records default to draft and old single-image metadata is preserved', async t => {
  const { root, settings } = await fixture(t);
  const p=payload();delete p.data.draft;
  const saved=await saveRecord(settings,p);assert.equal(saved.data.draft,true);
  const file=join(root,'src/events/test-event.md');
  const text=(await readFile(file,'utf8')).replace('images: []\n','').replace('heroImage: \'\'\n','').replace('---\n','---\nimage: /assets/old.jpg\nimageAlt: Existing photo\n');
  await writeFile(file,text);const old=await readRecord(settings,'test-event');assert.equal(old.legacyImage,true);
  const next=await saveRecord(settings,existing(old,{body:'Changed text.'}));assert.equal(next.data.image,'/assets/old.jpg');assert.equal(next.data.imageAlt,'Existing photo');
});
test('multiple uploads keep the chosen default independent of order and preserve original bytes', async t => {
  const { root, settings } = await fixture(t);
  const bytes = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#276abc' } }).png().toBuffer();
  const p = payload({ images: ['first','second'].map(clientId => ({ source: 'new', clientId, data: bytes.toString('base64'), alt: `Alt ${clientId}`, caption: clientId })), heroImage: 'second' });
  const saved = await saveRecord(settings, p);
  assert.equal(saved.data.heroImage, saved.data.images[1].id);
  assert.deepEqual(await readFile(join(root, saved.data.images[0].original)), bytes);
  assert.equal((await sharp(join(root, 'src' + saved.data.images[0].src)).metadata()).format, 'webp');
  const next = await saveRecord(settings, existing(saved, { images: [...saved.images].reverse() }));
  assert.equal(next.data.heroImage, saved.data.heroImage);
  assert.equal(next.data.images[0].id, saved.data.heroImage);
});
test('a failed multi-file commit rolls images and Markdown back together', async t => {
  const { root, settings } = await fixture(t);
  const saved = await saveRecord(settings, payload());
  const path = join(root, 'src/events/test-event.md'), before = await readFile(path, 'utf8');
  await assert.rejects(saveRecord(settings, existing(saved, { body: 'Must not be installed.' }), { failAfter: 1 }), /Simulated commit/);
  assert.equal(await readFile(path, 'utf8'), before);
  assert.deepEqual(await readdir(join(root, '.content-tools/staging')), []);
});
test('a process killed between image and Markdown commits is recovered before the next write', async t => {
  const { root, settings } = await fixture(t);
  const bytes = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#276abc' } }).png().toBuffer();
  const saved = await saveRecord(settings, payload({ images: [{ source: 'new', clientId: 'image', data: bytes.toString('base64'), alt: 'Test original' }] }));
  const before = await readFile(join(root,'src/events/test-event.md'),'utf8');
  const crashed = spawnSync(process.execPath,[fileURLToPath(new URL('./fixtures/crash-save.mjs',import.meta.url)),root],{encoding:'utf8'});
  assert.equal(crashed.status,67,crashed.stdout+crashed.stderr);
  await recoverInterruptedSave(await loadConfig(root, 'blog'));
  assert.equal(await readFile(join(root,'src/events/test-event.md'),'utf8'),before);
  assert.deepEqual(await readFile(join(root,saved.data.images[0].original)),bytes);
  assert.deepEqual(await readdir(join(root,'.content-tools/staging')),[]);
  const next=await saveRecord(settings,existing(saved,{body:'Saved after recovery.'}));
  assert.equal(next.body.trim(),'Saved after recovery.');
});
test('paths stay within the site and do not follow links', async t => {
  const { root } = await fixture(t);
  await assert.rejects(sitePath(root, '../elsewhere'), /stay inside/);
  await symlink('/tmp', join(root, 'src/linked'), 'dir');
  await assert.rejects(sitePath(root, 'src/linked/file.md'), /symbolic links/);
});
