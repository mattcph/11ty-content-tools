#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { startServer } from '../src/server.mjs';
import { importContent, loadConfig, readRecord, listRecords, listArchives, archiveProduct, restoreProduct } from '../src/authoring.mjs';
import { installFrontend, ejectFrontend, updateFrontend } from '../src/frontend.mjs';
import { installSite } from '../src/install.mjs';
import { createSample, draftFromSample } from '../src/samples.mjs';
import { presetFor } from '../src/presets.mjs';

export async function main(args = process.argv.slice(2)) {
  if (args.includes('--help')) { console.log('content-tools [serve|events|basic-news|blog|products|members] --site <folder> [--port <number>] [--json]\n\nStart the service and choose a tool on its landing page, or open a named form directly.\nAuthoring: read|list|schema --collection <type>; validate|import --input <manifest.json> [--dry-run]; archives|remove|restore; sample [--from <slug>] [--dry-run]; draft-from-sample --slug <sample> [--dry-run]; init-frontend; eject <tool|file>... | --all [--dry-run]; update [--apply] [--force] [--write-new]; install [--collections news,events,blog,products,members] [--site-url <address>] [--add feed-links,sitemap] [--no-landing] [--dry-run]. All accept --site and --json.'); return; }
  let preset, action;
  const actions = ['read', 'list', 'schema', 'validate', 'import', 'archives', 'remove', 'restore', 'init-frontend', 'eject', 'update', 'install', 'sample', 'draft-from-sample'];
  if (args[0] && !args[0].startsWith('--')) { const command = args.shift(); if (actions.includes(command)) action = command; else if (command !== 'serve') preset = presetFor(command); }
  const options = { names: [] };
  while (args.length) {
    const flag = args.shift();
    if (flag === '--json') options.json = true;
    else if (flag === '--dry-run') options.dryRun = true;
    else if (flag === '--no-landing') options.noLanding = true;
    else if (['--all', '--apply', '--force', '--write-new'].includes(flag)) options[flag.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = true;
    else if (action === 'eject' && !flag.startsWith('--')) options.names.push(flag);
    else if (['--site', '--port', '--collection', '--input', '--slug', '--etag', '--archive', '--from', '--collections', '--site-url', '--root', '--add'].includes(flag) && args[0] && !args[0].startsWith('--')) options[flag.slice(2)] = args.shift();
    else throw new Error(`Unknown option or missing value: ${flag}`);
  }
  // The app passes the site folder as --root, as it does to the engine.
  if (options.root && !options.site) options.site = options.root;
  if (options.port !== undefined && (!/^\d+$/.test(options.port) || +options.port > 65535)) throw new Error('Port must be between 0 and 65535.');
  if (options.dryRun && !['validate', 'import', 'install', 'eject', 'sample', 'draft-from-sample'].includes(action)) throw new Error('--dry-run is supported for validate, import, install, eject, sample and draft-from-sample.');
  if (action) {
    let result;
    if (action === 'init-frontend') result = await installFrontend(options.site || process.cwd());
    else if (action === 'eject') result = await ejectFrontend(options.site || process.cwd(), options.names, { dryRun: options.dryRun, all: options.all });
    else if (action === 'update') result = await updateFrontend(options.site || process.cwd(), { apply: options.apply, force: options.force, writeNew: options.writeNew });
    else if (action === 'install') result = await installSite(options.site || process.cwd(), { dryRun: options.dryRun, landing: !options.noLanding, siteUrl: options['site-url'], ...(options.add ? { add: options.add.split(',') } : {}), ...(options.collections ? { collections: options.collections.split(',') } : {}) });
    else if (['validate', 'import'].includes(action)) result = await importContent({ site: options.site, input: options.input, dryRun: action === 'validate' || options.dryRun });
    else {
      const settings = await loadConfig(options.site || process.cwd(), options.collection || 'products');
      if (action === 'sample') result = await createSample(settings, { dryRun: options.dryRun, from: options.from });
      if (action === 'draft-from-sample') result = await draftFromSample(settings, options.slug, { dryRun: options.dryRun });
      if (action === 'read') result = await readRecord(settings, options.slug);
      if (action === 'list') result = await listRecords(settings);
      if (action === 'schema') result = { collection: settings.collection, fields: settings.fields, timezone: settings.timezone, maxImages: settings.maxImages };
      if (action === 'archives') result = await listArchives(settings);
      if (action === 'remove') result = await archiveProduct(settings, { slug: options.slug, etag: options.etag });
      if (action === 'restore') result = await restoreProduct(settings, { archiveId: options.archive });
    }
    console.log(JSON.stringify(result, null, options.json ? 0 : 2)); return result;
  }
  const running = await startServer({ site: options.site, port: Number(options.port || 0), collection: preset?.key });
  console.log(options.json ? JSON.stringify({ event: 'ready', url: running.url, root: running.settings.root }) : `${preset?.label || 'Content tools'}: ${running.url}\nSite: ${running.settings.root}\nPress Ctrl+C to stop.`);
  let stopping = false;
  const stop = async () => { if (!stopping) { stopping = true; await running.close(); } };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  return running;
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main().catch(error => { console.error(JSON.stringify({ error: error.message, status: error.status || 500, field: error.field })); process.exitCode = 1; });
