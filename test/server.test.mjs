import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, payload } from './helpers.mjs';
import { startServer } from '../src/server.mjs';

test('the local utility serves the form and saves through authenticated APIs without an engine', async t => {
  const { root } = await fixture(t);
  const server = await startServer({ site: root }); t.after(server.close);
  assert.equal((await fetch(server.origin)).status, 200);
  assert.equal((await fetch(server.origin + '/api/meta')).status, 403);
  assert.equal((await fetch(server.origin + '/api/catalog')).status, 403);
  const headers = { 'x-content-tools-token': server.token, 'content-type': 'application/json' };
  const catalog = await (await fetch(server.origin + '/api/catalog', { headers })).json();
  assert.deepEqual(catalog.tools.filter(tool=>tool.available).map(tool=>tool.key),['events','news','blog','products','members']);
  assert.equal(catalog.tools.find(tool=>tool.key==='products').available,true);
  assert.equal(catalog.tools.find(tool=>tool.key==='products').href,'/?collection=products');
  assert.equal(new URL(server.url).search,'');
  const meta = await (await fetch(server.origin + '/api/meta', { headers })).json();
  assert.ok(meta.fields.some(field => field.key === 'organiser'));
  const badOrigin = await fetch(server.origin + '/api/save', { method: 'POST', headers: { ...headers, origin: 'https://another.test' }, body: JSON.stringify(payload()) });
  assert.equal(badOrigin.status, 403);
  const saved = await fetch(server.origin + '/api/save', { method: 'POST', headers, body: JSON.stringify(payload()) });
  assert.equal(saved.status, 200, await saved.clone().text());
  const record = await saved.json(); assert.equal(record.slug, 'test-event');
  const listed = await (await fetch(server.origin + '/api/records', { headers })).json();
  assert.ok(listed.some(item => item.slug === 'test-event'));
  assert.equal((await fetch(server.origin + '/api/record?slug=../../outside', { headers })).status, 400);
});
