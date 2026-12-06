import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { loadConfigs } from './core/config.mjs';
import { presetFor, toolCatalog } from './presets.mjs';
import { refreshSettings } from './core/registries.mjs';
import { readOps, writeOps } from './core/api.mjs';
import { InputError } from './core/files.mjs';
import { limits } from './core/media.mjs';
import { recoverInterruptedSave } from './core/transaction.mjs';
import { writeRecovery } from './core/draft-recovery.mjs';

// The files of public/ that the page uses, by their address: the page, its script and style, the form's own modules and style, and the editor it vendors.
const mimes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const staticPath = /^\/(?:app\.js|styles\.css|form\/[a-z-]+\.(?:mjs|css)|vendor\/overtype\.min\.js)$/;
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
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) throw new InputError('This utility answers only its own local origin.', 403);
      const url = new URL(req.url, origin);
      if (req.method === 'GET' && (url.pathname === '/' || staticPath.test(url.pathname))) {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        res.setHeader('content-type', mimes[file.slice(file.lastIndexOf('.'))]); res.end(await readFile(new URL(`../public/${file}`, import.meta.url))); return;
      }
      if (!equal(req.headers['x-content-tools-token'], token)) throw new InputError('Open the current utility link first.', 403);
      if (req.method === 'GET' && url.pathname === '/api/catalog') { send(200, { siteName: settings.siteName, previewUrl: settings.previewUrl, tools: toolCatalog(allSettings) }); return; }
      const active = await refreshSettings(allSettings.find(item => item.collection === presetFor(url.searchParams.get('collection') || settings.collection).key));
      const op = url.pathname.startsWith('/api/') ? url.pathname.slice(5) : '';
      if (req.method === 'GET' && Object.hasOwn(readOps, op)) {
        const answer = await readOps[op](allSettings, active, Object.fromEntries(url.searchParams));
        if (answer?.bytes) { res.setHeader('content-type', 'application/octet-stream'); res.end(answer.bytes); } else send(200, answer);
        return;
      }
      if (req.method === 'POST' && Object.hasOwn(writeOps, op)) { send(200, await writeOps[op](active, await jsonBody(req), {})); return; }
      if (req.method === 'POST' && op === 'recovery') { send(200, await writeRecovery(active, await jsonBody(req))); return; }
      throw new InputError('Not found.', 404);
    } catch (error) { send(error.status || (error.code === 'ENOENT' ? 404 : 500), { error: error.status ? error.message : error.code === 'ENOENT' ? 'File not found.' : 'The operation failed. Your content was not saved.', fields: error.fields || {}, field: error.field }); if (!error.status && error.code !== 'ENOENT') console.error(error); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, token, url: `${origin}/${collection ? `?collection=${settings.collection}` : ''}#${token}`, settings, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
