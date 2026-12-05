import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { fixture, repo } from './helpers.mjs';
import { importContent, loadConfig, readRecord, saveRecord, archiveProduct, listArchives, restoreProduct } from '../src/authoring.mjs';
import { hash } from '../src/core/files.mjs';

const png = await sharp({create:{width:40,height:30,channels:3,background:'#276abc'}}).png().toBuffer();
const manifest = type => ({ schema:1, collection:type, operation:'create', data:{title:'Imported '+type,slug:'imported-'+type, date:'2026-01-01T10:00',timezone:'Europe/Copenhagen',introduction:'A supplied introduction.', ...(type==='events'?{starts:'2027-01-01T10:00',location:'Online'}:{}), ...(type==='products'?{manufacturer:'template-review',productType:'template',status:'current',shortDescription:'A supplied short description.'}:{}), ...(type==='members'?{level:'full-a',shortDescription:'A supplied short description.'}:{})},bodyFile:'source.md',sources:['source.md'],images:[{key:'primary',path:'image.png',alt:'Supplied image description'}],heroImage:'primary' });

test('agent import validates and creates all five content types through the shared writer without a server',async t=>{
 const {root}=await fixture(t,{editorial:true,products:true,members:true});
 await writeFile(join(root,'source.md'),'Supplied **Markdown** body.');await writeFile(join(root,'image.png'),png);
 for(const type of ['events','news','blog','products','members']){
  const input=join(root,`import-${type}.json`),data=manifest(type);await writeFile(input,JSON.stringify(data));
  const checked=await importContent({site:root,input,dryRun:true});assert.equal(checked.valid,true);
  await assert.rejects(readFile(join(root,`src/${type}/${data.data.slug}.md`)),{code:'ENOENT'});
  const created=await importContent({site:root,input});assert.equal(created.draft,true);assert.equal(created.images,1);
  const settings=await loadConfig(root,type),record=await readRecord(settings,data.data.slug);
  assert.equal(record.body.trim(),'Supplied **Markdown** body.');assert.equal(record.data.imageAlt,'Supplied image description');
  const provenance=JSON.parse(await readFile(join(root,settings.sources,hash(record.data.id).slice(0,24)+'.json'),'utf8'));
  assert.ok(provenance.files.some(file=>file.name==='source.md'));assert.equal(provenance.files.some(file=>file.name.includes(root)),false);
  const repeated=await importContent({site:root,input});assert.equal(repeated.alreadyImported,true);assert.equal(repeated.etag,record.etag);
  const updated={...data,operation:'update',originalSlug:record.slug,etag:record.etag,data:{title:'Revised title',slug:record.slug},body:'Revised body.',bodyFile:undefined,images:undefined,heroImage:undefined};
  await writeFile(input,JSON.stringify(updated));await importContent({site:root,input});
  const next=await readRecord(settings,record.slug);assert.equal(next.data.id,record.data.id);assert.equal(next.data.heroImage,record.data.heroImage);
  await assert.rejects(importContent({site:root,input}),/changed/);
 }
});
test('invalid imports leave content intact and CLI returns structured errors',async t=>{
 const {root}=await fixture(t,{products:true});await writeFile(join(root,'source.md'),'Body.');await writeFile(join(root,'image.png'),png);
 const input=join(root,'import.json');
 for(const patch of [{unresolved:['Unknown manufacturer']},{data:{...manifest('products').data,manufacturer:'unknown'}},{images:[{path:'image.png',alt:''}]},{heroImage:'missing'}, {sources:'invalid'}]){
  await writeFile(input,JSON.stringify({...manifest('products'),...patch}));await assert.rejects(importContent({site:root,input,dryRun:true}));
 }
 assert.equal((await readdir(join(root,'src/products'))).filter(name=>name.endsWith('.md')).length,0);
 const child=spawnSync(process.execPath,[join(repo,'bin/content-tools.mjs'),'validate','--site',root,'--input',input,'--json'],{encoding:'utf8'});
 assert.equal(child.status,1);assert.ok(JSON.parse(child.stderr).error);
});
test('restore refuses collisions, rolls back failures, and retains source reports',async t=>{
 const {root}=await fixture(t,{products:true});await writeFile(join(root,'source.md'),'Body.');await writeFile(join(root,'image.png'),png);
 const input=join(root,'import.json');await writeFile(input,JSON.stringify(manifest('products')));await importContent({site:root,input});
 const settings=await loadConfig(root,'products'),record=await readRecord(settings,'imported-products');
 await archiveProduct(settings,{slug:record.slug,etag:record.etag});const [entry]=await listArchives(settings);
 await assert.rejects(restoreProduct(settings,{archiveId:entry.archiveId},{failAfter:1}),/Simulated/);assert.equal((await listArchives(settings)).length,1);
 await restoreProduct(settings,{archiveId:entry.archiveId});assert.equal((await listArchives(settings)).length,0);
 const next=await readRecord(settings,record.slug);assert.equal(next.etag,record.etag);assert.deepEqual(next.data.images,record.data.images);
 assert.ok(await readFile(join(root,settings.sources,hash(next.data.id).slice(0,24)+'.json')));
});
