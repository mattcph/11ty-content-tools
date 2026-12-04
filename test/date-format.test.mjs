import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatDate } from '../src/core/dates.mjs';
import { loadConfig } from '../src/core/config.mjs';

test('a date is shown long by default, and as year-month-day when the site asks for it', () => {
  const when = '2026-12-04T14:30:00+01:00';
  assert.equal(formatDate('2026-12-04', 'Europe/Copenhagen'), '4 December 2026');
  assert.equal(formatDate('2026-12-04', 'Europe/Copenhagen', 'iso'), '2026-12-04');
  assert.match(formatDate(when, 'Europe/Copenhagen'), /^4 December 2026.*14:30$/);
  assert.equal(formatDate(when, 'Europe/Copenhagen', 'iso'), '2026-12-04 14:30');
  assert.equal(formatDate('2026-12-04T23:30:00Z', 'Europe/Copenhagen', 'iso'), '2026-12-05 00:30', 'the time is the one in the site timezone');
});

test('dateFormat in content-tools.config.json is long unless the site says iso, and anything else is refused', async t => {
  const root = await mkdtemp(join(tmpdir(), 'content-tools-date-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal((await loadConfig(root, 'news')).dateFormat, 'long');
  await writeFile(join(root, 'content-tools.config.json'), JSON.stringify({ schema: 1, dateFormat: 'iso' }));
  assert.equal((await loadConfig(root, 'news')).dateFormat, 'iso');
  await writeFile(join(root, 'content-tools.config.json'), JSON.stringify({ schema: 1, dateFormat: 'dd-mm-yyyy' }));
  await assert.rejects(loadConfig(root, 'news'), /dateFormat must be one of: long, iso/);
});
