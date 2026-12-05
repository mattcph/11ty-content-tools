import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/core/config.mjs';

export const repo = fileURLToPath(new URL('../', import.meta.url));
export async function fixture(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'content-tools-events-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  // Fixtures contain only the checked-in template, never content or uploads created while trying the example.
  await cp(join(repo, 'examples/events/src/_includes'), join(root, 'src/_includes'), { recursive: true });
  await cp(join(repo, 'examples/events/src/assets/content-tools'), join(root, 'src/assets/content-tools'), { recursive: true });
  await mkdir(join(root, 'src/events'), { recursive: true });
  await mkdir(join(root, 'src/assets'), { recursive: true });
  for (const file of ['index.njk','events/events.11tydata.js','events/index.njk','events/template-review.md']) await cp(join(repo,'examples/events/src',file), join(root,'src',file));
  if (options.editorial) for (const type of ['news','blog']) await cp(join(repo,'examples/events/src',type),join(root,'src',type),{recursive:true,filter: file => !file.endsWith('.md')});
  if (options.products) for (const type of ['products', '_data']) await cp(join(repo, 'examples/events/src', type), join(root, 'src', type), { recursive: true, filter: file => !file.endsWith('.md') });
  if (options.members) {
    await cp(join(repo, 'examples/events/src/_data/memberLevels.json'), join(root, 'src/_data/memberLevels.json'), { recursive: true });
    await cp(join(repo, 'examples/events/src/members'), join(root, 'src/members'), { recursive: true, filter: file => !file.endsWith('.md') });
  }
  await cp(join(repo, 'examples/events/content-tools.config.json'), join(root, 'content-tools.config.json'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ type: 'module', private: true }));
  await mkdir(join(root, 'node_modules/@11ty'), { recursive: true });
  await symlink(repo, join(root, 'node_modules/11ty-content-tools'), 'dir');
  await symlink(join(repo, 'node_modules/@11ty/eleventy'), join(root, 'node_modules/@11ty/eleventy'), 'dir');
  if (options.engine) await symlink(fileURLToPath(new URL('../../11ty-scms-engine/', import.meta.url)), join(root, 'node_modules/11ty-scms-engine'), 'dir');
  return { root, settings: await loadConfig(root) };
}
export const payload = (over = {}) => ({
  data: { title: 'Test event', slug: 'test-event', draft: false, date: '2026-01-01T10:00', timezone: 'Europe/Copenhagen', starts: '2027-02-01T10:00', ends: '2027-02-01T11:00', location: 'Test venue', introduction: 'A test introduction.', author: 'Test author', tags: 'audio' },
  body: 'Test **event** content.', images: [], ...over
});
export const existing = (record, over = {}) => ({ originalSlug: record.slug, etag: record.etag, data: { ...record.data }, body: record.body, images: record.images, heroImage: record.data.heroImage, ...over });
