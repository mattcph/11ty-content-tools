import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fixture, payload, repo } from './helpers.mjs';
import { loadConfig } from '../src/core/config.mjs';
import { imageBytes, listRecords, readRecord, saveRecord } from '../src/core/records.mjs';
import { groupMembers } from '../src/members.mjs';
import { checkSvg, svgProblems } from '../src/core/svg.mjs';
import { entries } from '../src/scms.mjs';

const png = await readFile(new URL('../samples/image-1.png', import.meta.url));
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20" width="40" height="20"><rect width="40" height="20" fill="#06c"/></svg>';
const member = (over = {}, images = [], heroImage = '', body = '') => ({ data: { title: 'Northwind', slug: 'northwind', draft: false, level: 'full-a', ...over }, body, images, heroImage });
const upload = (clientId, name, bytes, alt = name) => ({ source: 'new', clientId, name, data: Buffer.from(bytes).toString('base64'), alt });
const setup = async t => {
  const { root } = await fixture(t, { members: true });
  return { root, settings: await loadConfig(root, 'members') };
};

test('the levels of a site are in the form, in the order its registry gives, and a member must have one of them', async t => {
  const { settings } = await setup(t);
  const level = settings.fields.find(field => field.key === 'level');
  assert.deepEqual(level.options, ['sustaining', 'full-a', 'member-b', 'observer'], 'by the order number, not by the file');
  assert.equal(level.optionLabels.observer, 'Observer');
  assert.deepEqual(settings.fields.map(field => field.key), ['title', 'slug', 'draft', 'level', 'website', 'shortDescription', 'body'], 'no date, author or tags: a member is not an article');
  await assert.rejects(saveRecord(settings, member({ level: 'gold' })), error => error.field === 'level' && /Choose an allowed Membership level/.test(error.message));
  await assert.rejects(saveRecord(settings, member({ level: '' })), /Membership level is required/);
});

test('a member is saved with a logo, a short and a long description and a gallery, and has none of an article\'s fields', async t => {
  const { settings } = await setup(t);
  const saved = await saveRecord(settings, member({ shortDescription: 'Loudspeakers.', website: 'https://northwind.example/' }, [upload('logo', 'logo.png', png, 'Northwind logo'), upload('one', 'stage.png', png, 'On stage')], 'logo', 'A **long** text.'));
  assert.equal(saved.url, '/members/northwind/');
  const { data } = saved;
  assert.deepEqual([data.contentType, data.level, data.description, data.shortDescription, data.website], ['member', 'full-a', 'Loudspeakers.', 'Loudspeakers.', 'https://northwind.example/']);
  for (const key of ['date', 'timezone', 'author', 'introduction']) assert.equal(Object.hasOwn(data, key), false, key);
  assert.deepEqual(data.tags, ['members']);
  assert.equal(data.images.length, 2);
  assert.equal(data.heroImage, data.images[0].id, 'the logo is the marked image');
  const bare = await saveRecord(settings, member({ title: 'Plain', slug: 'plain' }));
  assert.equal(Object.hasOwn(bare.data, 'description'), false, 'a member with no short description has none');
});

test('a logo may be an SVG: it is kept as the file it is, and nothing is made from it', async t => {
  const { root, settings } = await setup(t);
  const saved = await saveRecord(settings, member({}, [upload('logo', 'logo.svg', svg, 'Logo')], 'logo'));
  const [logo] = saved.data.images;
  assert.match(logo.src, /\.svg$/);
  assert.equal(logo.card, logo.src, 'there is no smaller size of a drawing');
  assert.deepEqual([logo.width, logo.height], [40, 20]);
  assert.match(logo.original, /\.svg$/);
  assert.equal(await readFile(join(root, logo.original), 'utf8'), svg);
  assert.equal(await readFile(join(root, 'src', logo.src.slice(1)), 'utf8'), svg, 'the public file is the same file');
  assert.equal((await imageBytes(settings, 'northwind', logo.id, 'card')).toString(), svg);
  assert.equal((await imageBytes(settings, 'northwind', logo.id)).toString(), svg);
  // Saved again with the logo as it is, it is the same logo.
  const again = await saveRecord(settings, { ...member({}, saved.images, saved.data.heroImage), originalSlug: 'northwind', etag: saved.etag, data: { ...saved.data } });
  assert.equal(again.data.images[0].id, logo.id);
});

test('an SVG that could run or reach something is refused, with the reason, and only a logo may be one', async t => {
  const { settings } = await setup(t);
  const wrap = inner => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10" width="10" height="10">${inner}</svg>`;
  const refused = {
    'has a script': wrap('<script>alert(1)</script>'),
    'event attribute': wrap('<rect width="10" height="10" onload="alert(1)"/>'),
    'something outside itself (href)': wrap('<use xlink:href="https://evil.example/x.svg#a"/>'),
    'something outside itself (url())': wrap('<rect width="10" height="10" fill="url(https://evil.example/p)"/>'),
    'DOCTYPE or entities': `<!DOCTYPE svg [<!ENTITY a "b">]>${wrap('<rect width="10" height="10"/>')}`,
    'foreignObject': wrap('<foreignObject width="10" height="10"><p xmlns="http://www.w3.org/1999/xhtml">x</p></foreignObject>'),
    'script address': wrap('<a href="javascript:alert(1)"><rect width="10" height="10"/></a>'),
    'imports a style sheet': wrap('<style>@import url(#x);</style>')
  };
  for (const [why, text] of Object.entries(refused)) {
    await assert.rejects(saveRecord(settings, member({}, [upload('logo', 'logo.svg', text)], 'logo')), error => /This SVG can not be used/.test(error.message), why);
  }
  assert.deepEqual(svgProblems(wrap('<use href="#a"/><rect fill="url(#a)" width="1" height="1"/>')), [], 'a part of the drawing itself is fine');
  await assert.rejects(checkSvg(Buffer.alloc(256 * 1024 + 1, 32)), /at most 256 KB/);
  await assert.rejects(checkSvg(Buffer.from('<svg><rect></svg>')), /not a drawing that can be read/);
  await assert.rejects(saveRecord(settings, member({}, [upload('logo', 'logo.png', png), upload('two', 'two.svg', svg)], 'logo')), /An SVG can only be the logo/);
  // Another tool takes no SVG.
  const events = await loadConfig(settings.root, 'events');
  await assert.rejects(saveRecord(events, payload({ images: [upload('a', 'a.svg', svg)], heroImage: 'a' })), /Use JPEG, PNG, WebP or GIF images/);
});

test('members are listed by level in the registry\'s order and by name inside each level, and the Entries list says the level', async t => {
  const { root, settings } = await setup(t);
  for (const [title, slug, level] of [['zeta', 'zeta', 'full-a'], ['Alpha', 'alpha', 'observer'], ['beta', 'beta', 'sustaining'], ['Éclair', 'eclair', 'full-a'], ['Item 10', 'item-10', 'member-b'], ['Item 2', 'item-2', 'member-b']]) {
    await saveRecord(settings, member({ title, slug, level }));
  }
  assert.deepEqual((await listRecords(settings)).map(item => item.slug), ['beta', 'eclair', 'zeta', 'item-2', 'item-10', 'alpha']);
  const listed = (await entries(root)).tools.find(tool => tool.tool === 'members');
  assert.deepEqual(listed.entries.map(item => [item.slug, item.group]), [['beta', 'Sustaining Member'], ['eclair', 'Full Member A'], ['zeta', 'Full Member A'], ['item-2', 'Member B'], ['item-10', 'Member B'], ['alpha', 'Observer']]);
  assert.equal(listed.entriesAt, '/members/');
});

test('members are grouped by level in the registry\'s order and sorted by name in each group; an unknown level has a group at the end', () => {
  const item = (title, level) => ({ data: { title, level } });
  const levels = { a: { label: 'Level A', showLogo: true, logoSize: 'large' }, b: { label: 'Level B', showLogo: false, logoSize: 'small' }, c: { label: 'Level C' } };
  const groups = groupMembers([item('beta', 'b'), item('Zed', 'a'), item('alpha', 'a'), item('stray', 'gone'), item('Émile', 'a')], levels, ['b', 'a', 'c']);
  assert.deepEqual(groups.map(group => [group.key, group.label, group.showLogo, group.logoSize, group.members.map(entry => entry.data.title)]), [
    ['b', 'Level B', false, 'small', ['beta']], ['a', 'Level A', true, 'large', ['alpha', 'Émile', 'Zed']], ['', 'Other', true, 'large', ['stray']]], 'a level with no member has no group');
});

test('a site builds its members in groups, with a page for each member that has something to read, and a card with no logo for a level without logos', async t => {
  const { root, settings } = await setup(t);
  await saveRecord(settings, member({ title: 'Northwind', slug: 'northwind', shortDescription: 'Speakers.' }, [upload('logo', 'logo.png', png, 'Northwind logo'), upload('g1', 'stage.png', png, 'On stage')], 'logo', 'The long text.'));
  await saveRecord(settings, member({ title: 'Acme', slug: 'acme', level: 'sustaining' }, [upload('logo', 'logo.svg', svg, 'Acme logo')], 'logo'));
  await saveRecord(settings, member({ title: 'Small Co', slug: 'small-co', level: 'member-b' }, [upload('logo', 'logo.png', png, 'Small logo')], 'logo'));
  await saveRecord(settings, member({ title: 'Watcher', slug: 'watcher', level: 'observer' }, [upload('logo', 'logo.png', png, 'Watcher logo')], 'logo'));
  await writeFile(join(root, 'eleventy.config.mjs'), `import {contentPlugin,loadConfigs} from '11ty-content-tools/eleventy';
const settings=await loadConfigs(process.cwd(),['members']);
export default function(c){c.addPlugin(contentPlugin,{settings,feeds:false,sitemap:false});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false,htmlTemplateEngine:'njk'};}
`);
  const built = spawnSync(process.execPath, [join(repo, 'node_modules/@11ty/eleventy/cmd.cjs'), '--config=eleventy.config.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const list = await readFile(join(root, 'dist/members/index.html'), 'utf8');
  const headings = [...list.matchAll(/<h2 id="member-level-\d+">([^<]*)<\/h2>/g)].map(found => found[1]);
  assert.deepEqual(headings, ['Sustaining Member', 'Full Member A', 'Member B', 'Observer']);
  const card = name => list.match(new RegExp(`<article class="member-card[^"]*"[^>]*data-member-id="[^"]*"[^>]*>(?:(?!</article>).)*<h3>${name}</h3>(?:(?!</article>).)*</article>`, 's'))?.[0] ?? '';
  assert.match(card('Northwind'), /member-card-large/);
  assert.match(card('Northwind'), /<img src="[^"]+\.webp"/);
  assert.match(card('Northwind'), /Read more/, 'a long description and a gallery');
  assert.match(card('Acme'), /<img src="[^"]+\.svg"/, 'an SVG logo is shown as an image');
  assert.doesNotMatch(card('Acme'), /Read more/, 'a logo alone is a card');
  assert.match(card('Small Co'), /member-card-small/);
  assert.match(card('Watcher'), /member-card-text-only/);
  assert.doesNotMatch(card('Watcher'), /<img/, 'a level without logos has none');
  const page = await readFile(join(root, 'dist/members/northwind/index.html'), 'utf8');
  assert.match(page, /<h1>Northwind<\/h1>/);
  assert.match(page, /Full Member A/);
  assert.match(page, /The long text\./);
  assert.match(page, /class="ct-gallery"/);
  assert.ok(existsSync(join(root, 'dist/members/acme/index.html')));
});

test('a build that runs again after the settings changed uses the new address for the section links and the feed', async t => {
  const { root, settings } = await fixture(t);
  await saveRecord(settings, payload());
  await writeFile(join(root, 'eleventy.config.mjs'), `import {contentPlugin,loadConfigs} from '11ty-content-tools/eleventy';
const settings=await loadConfigs(process.cwd(),['events']);
export default function(c){c.addPlugin(contentPlugin,{settings,sitemap:false});c.addPassthroughCopy({'src/assets':'assets'});return {dir:{input:'src',output:'dist'},templateFormats:['md','njk','11ty.js'],markdownTemplateEngine:false,htmlTemplateEngine:'njk'};}
`);
  const { default: Eleventy } = await import(new URL('../node_modules/@11ty/eleventy/src/Eleventy.js', import.meta.url));
  const before = process.cwd();
  process.chdir(root);
  try {
    const site = new Eleventy('src', 'dist', { configPath: join(root, 'eleventy.config.mjs'), quietMode: true });
    await site.init();
    await site.write();
    assert.ok(existsSync(join(root, 'dist/events/feed.xml')));
    assert.match(await readFile(join(root, 'dist/events/index.html'), 'utf8'), /<nav class="ct-nav"[^>]*><a href="\/events\/">/);
    const config = JSON.parse(await readFile(join(root, 'content-tools.config.json'), 'utf8'));
    await writeFile(join(root, 'content-tools.config.json'), JSON.stringify({ ...config, collections: { ...config.collections, events: { ...config.collections?.events, urlPrefix: '/about/events/' } } }));
    await writeFile(join(root, 'src/events/events.11tydata.js'), "import { eventData } from '11ty-content-tools/eleventy';\nexport default eventData({ layout: 'content-tools/event.njk', urlPrefix: '/about/events/' });\n");
    await site.init();
    await site.write();
    assert.ok(existsSync(join(root, 'dist/about/events/feed.xml')), 'the feed follows the address');
    assert.match(await readFile(join(root, 'dist/events/index.html'), 'utf8'), /<nav class="ct-nav"[^>]*><a href="\/about\/events\/">/, 'the section link follows it too');
  } finally {
    process.chdir(before);
  }
});
