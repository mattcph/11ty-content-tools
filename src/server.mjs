import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { loadConfigs } from './core/config.mjs';
import { presetFor, toolCatalog } from './presets.mjs';
import { imageBytes, listRecords, readRecord, saveRecord } from './core/records.mjs';
import { refreshProductSettings } from './core/product-registries.mjs';
import { addManufacturer, archiveProduct, listArchives, restoreProduct } from './core/product-actions.mjs';
import { createSample, draftFromSample } from './samples.mjs';
import { InputError, hash } from './core/files.mjs';
import { limits } from './core/media.mjs';
import { recoverInterruptedSave } from './core/transaction.mjs';

const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/drafts.js': ['drafts.js', 'text/javascript; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/styles.css': ['styles.css', 'text/css; charset=utf-8'] };
const equal = (a, b) => typeof a === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
async function jsonBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new InputError('Send JSON.', 415);
  const chunks = []; let length = 0;
  for await (const chunk of req) { length += chunk.length; if (length > limits.requestBytes) throw new InputError('This upload is too large.', 413); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw new InputError('Invalid JSON.'); }
}
export async function startServer({ site, port = 0, collection } = {}) {
  const allSettings = await loadConfigs(site || process.cwd()), token = randomBytes(32).toString('hex');
  const settings = allSettings.find(settings => settings.collection === presetFor(collection || 'events').key);
  await recoverInterruptedSave(settings);
  let origin;
  const server = createServer(async (req, res) => {
    const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
    res.setHeader('cache-control', 'no-store'); res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) throw new InputError('This utility answers only its own local origin.', 403);
      const url = new URL(req.url, origin);
      if (req.method === 'GET' && files[url.pathname]) {
        const [file, mime] = files[url.pathname]; res.setHeader('content-type', mime); res.end(await readFile(new URL(`../public/${file}`, import.meta.url))); return;
      }
      if (!equal(req.headers['x-content-tools-token'], token)) throw new InputError('Open the current utility link first.', 403);
      if (req.method === 'GET' && url.pathname === '/api/catalog') { send(200, { siteName: settings.siteName, previewUrl: settings.previewUrl, tools: toolCatalog(allSettings) }); return; }
      const active = await refreshProductSettings(allSettings.find(item => item.collection === presetFor(url.searchParams.get('collection') || settings.collection).key));
      if (req.method === 'GET' && url.pathname === '/api/meta') { send(200, { collection: active.collection, label: active.label, singular: active.singular, collections: allSettings.map(item => ({ key: item.collection, label: item.label })), fields: active.fields, siteKey: hash(active.root).slice(0, 24), productActions: active.collection === 'products', timezone: active.timezone, maxImages: active.maxImages, urlPrefix: active.urlPrefix, previewUrl: active.previewUrl, siteName: active.siteName, imageBytes: limits.imageBytes }); return; }
      if (req.method === 'GET' && url.pathname === '/api/records') { send(200, await listRecords(active)); return; }
      if (req.method === 'GET' && url.pathname === '/api/record') { send(200, await readRecord(active, url.searchParams.get('slug'))); return; }
      if (req.method === 'GET' && url.pathname === '/api/image') { res.setHeader('content-type', 'application/octet-stream'); res.end(await imageBytes(active, url.searchParams.get('slug'), url.searchParams.get('id'), url.searchParams.get('variant'))); return; }
      if (req.method === 'POST' && url.pathname === '/api/sample') { await jsonBody(req); send(200, await createSample(active)); return; }
      if (req.method === 'POST' && url.pathname === '/api/draft-from-sample') { const data = await jsonBody(req); send(200, await draftFromSample(active, data.slug)); return; }
      if (req.method === 'POST' && url.pathname === '/api/save') { send(200, await saveRecord(active, await jsonBody(req))); return; }
      if (req.method === 'POST' && url.pathname === '/api/manufacturer') { send(200, await addManufacturer(active, await jsonBody(req))); return; }
      if (req.method === 'GET' && url.pathname === '/api/archives') { send(200, await listArchives(active)); return; }
      if (req.method === 'POST' && url.pathname === '/api/restore') { send(200, await restoreProduct(active, await jsonBody(req))); return; }
      if (req.method === 'POST' && url.pathname === '/api/archive') { send(200, await archiveProduct(active, await jsonBody(req))); return; }
      throw new InputError('Not found.', 404);
    } catch (error) { send(error.status || (error.code === 'ENOENT' ? 404 : 500), { error: error.status ? error.message : error.code === 'ENOENT' ? 'File not found.' : 'The operation failed. Your content was not saved.', fields: error.fields || {}, field: error.field }); if (!error.status && error.code !== 'ENOENT') console.error(error); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, token, url: `${origin}/${collection ? `?collection=${settings.collection}` : ''}#${token}`, settings, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
