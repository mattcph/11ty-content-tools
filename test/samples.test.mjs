import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fixture,existing,repo} from './helpers.mjs';
import {loadConfig} from '../src/core/config.mjs';
import {createSample,draftFromSample} from '../src/samples.mjs';
import {saveRecord,listRecords,readRecord} from '../src/core/records.mjs';
import {markdown} from '../src/core/files.mjs';
import {isPublic} from '../src/core/dates.mjs';
import {startServer} from '../src/server.mjs';

test('all tools create validated, idempotent samples even in populated collections; fixture flags survive edits',async t=>{
 const {root}=await fixture(t,{editorial:true,products:true});
 for(const key of ['events','news','blog','products']){
  const settings=await loadConfig(root,key);
  const checked=await createSample(settings,{dryRun:true});assert.equal(checked.valid,true);assert.ok(checked.data.example);
  const before=await listRecords(settings),sample=await createSample(settings);assert.equal((await listRecords(settings)).length,before.length+1);
  assert.ok(sample.data.draft);assert.ok(sample.data.noindex);assert.equal(sample.images.length,2);
  const repeated=await createSample(settings);assert.equal(repeated.existing,true);assert.equal(repeated.data.id,sample.data.id);
  const revised=await saveRecord(settings,existing(sample,{data:{...sample.data,draft:false,example:false,noindex:false,contentStatus:'approved',sampleId:'changed'}}));
  assert.equal(revised.data.sampleId,sample.data.sampleId);assert.equal(revised.data.example,true);assert.equal(revised.data.noindex,true);assert.equal(revised.data.contentStatus,'example');
  assert.equal(isPublic({...revised.data,draft:false,example:false,noindex:false,contentStatus:'approved'}),false);
  const draft=await draftFromSample(settings,sample.slug);assert.ok(draft.data.draft);assert.equal(draft.data.example,false);assert.equal(draft.data.sampleId,undefined);assert.notEqual(draft.data.id,sample.data.id);assert.notEqual(draft.images[0].original,sample.images[0].original);
 }
 const cli=spawnSync(process.execPath,[join(repo,'bin/content-tools.mjs'),'sample','--site',root,'--collection','news','--dry-run','--json'],{encoding:'utf8'});assert.equal(cli.status,0,cli.stderr);assert.ok(JSON.parse(cli.stdout).existing);
});
test('sample slugs avoid human records and API sample actions remain authenticated and scoped',async t=>{
 const {root}=await fixture(t,{editorial:true,products:true}),settings=await loadConfig(root,'news');
 await saveRecord(settings,{data:{title:'Human record',slug:'sample-news-entry',draft:true,date:'2026-01-01T10:00',timezone:settings.timezone,introduction:'Human copy.'},body:'Human body.',images:[]});
 const created=await createSample(settings);assert.equal(created.slug,'sample-news-entry-2');assert.equal((await readRecord(settings,'sample-news-entry')).body.trim(),'Human body.');
 const server=await startServer({site:root});t.after(server.close);
 assert.equal((await fetch(server.origin+'/api/sample?collection=blog',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,403);
 const headers={'content-type':'application/json','x-content-tools-token':server.token};
 const saved=await fetch(server.origin+'/api/sample?collection=blog',{method:'POST',headers,body:'{}'});assert.equal(saved.status,200);assert.equal((await saved.json()).data.contentType,'blog');
 assert.equal((await listRecords(await loadConfig(root,'blog'))).length,1);
});
test('legacy date-only precision and explicit review exceptions survive text edits without changing existing addresses',async t=>{
 const {root}=await fixture(t,{editorial:true});
 const config=JSON.parse(await readFile(join(root,'content-tools.config.json'),'utf8'));config.collections.news={allowDateOnly:true,legacyReviewSlugs:['legacy']};await writeFile(join(root,'content-tools.config.json'),JSON.stringify(config));
 const settings=await loadConfig(root,'news');
 await writeFile(join(root,'src/news/legacy.md'),markdown({title:'Legacy',description:'Original introduction.',date:'2025-02-27',contentStatus:'placeholder',permalink:'/news/original-address/',extra:{keep:true}},'Original body.'));
 const loaded=await readRecord(settings,'legacy');assert.equal(loaded.form.date,'2025-02-27');assert.deepEqual(loaded.dateOnly,['date']);
 const saved=await saveRecord(settings,existing(loaded,{body:'Revised body.'}));assert.equal(saved.data.date,'2025-02-27');assert.equal(saved.data.permalink,'/news/original-address/');assert.equal(saved.data.contentStatus,'placeholder');assert.deepEqual(saved.data.extra,{keep:true});
 await assert.rejects(saveRecord(settings,existing(saved,{data:{...saved.data,date:'2025-02-30'}})),/invalid/);
});

test('the installed CLI dispatches through an npm executable symlink',async t=>{
 const {root}=await fixture(t,{editorial:true,products:true});await mkdir(join(root,'node_modules/.bin'),{recursive:true});
 const executable=join(root,'node_modules/.bin/content-tools');await symlink(join(repo,'bin/content-tools.mjs'),executable);
 const result=spawnSync(process.execPath,[executable,'sample','--site',root,'--collection','blog','--dry-run','--json'],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);assert.ok(result.stdout.trim());const data=JSON.parse(result.stdout);assert.equal(data.valid,true);assert.equal(data.data.example,true);
});
