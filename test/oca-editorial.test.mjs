import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {cp,mkdtemp,readFile,readdir,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {repo,existing} from './helpers.mjs';
import {loadConfig} from '../src/core/config.mjs';
import {createSample,draftFromSample} from '../src/samples.mjs';
import {saveRecord,readRecord} from '../src/core/records.mjs';
import {hash,parseMarkdown} from '../src/core/files.mjs';

const original=resolve(repo,'../sites/oca-alliance');
test('OCA connects all editorial tools: legacy pages, private samples, public imports, lists, feeds and both build modes', {skip:!existsSync(join(original,'tools/editorial/plugin.mjs'))}, async t=>{
 const root=await mkdtemp(join(tmpdir(),'oca-editorial-'));t.after(()=>rm(root,{recursive:true,force:true}));
 for(const name of ['src','tools','content-originals','content-sources','eleventy.config.js','eleventy.standalone.config.mjs','eleventy.rules.mjs','scms.json','content-tools.config.json','package.json'])if(existsSync(join(original,name)))await cp(join(original,name),join(root,name),{recursive:true,preserveTimestamps:true});
 await symlink(join(original,'node_modules'),join(root,'node_modules'),'dir');
 const snapshots=new Map();for(const key of ['news','events','products'])for(const name of await readdir(join(root,'src',key)))if(name.endsWith('.md'))snapshots.set(`${key}/${name}`,await readFile(join(root,'src',key,name),'utf8'));
 const run=(args,env={})=>{const p=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',env:{...process.env,SITE_ENV:'production',...env}});assert.equal(p.status,0,(p.stdout+p.stderr).slice(-6000));};
 const build=async preview=>{await rm(join(root,'dist'),{recursive:true,force:true});run([join(repo,'node_modules/@11ty/eleventy/cmd.cjs'),'--config=eleventy.standalone.config.mjs'],{CONTENT_TOOLS_PREVIEW:preview?'1':'0'});};
 const samples={};for(const key of ['news','events','blog','products']){const settings=await loadConfig(root,key);samples[key]=await createSample(settings);assert.equal((await createSample(settings)).data.id,samples[key].data.id);}
 await build(true);
 for(const [key,record]of Object.entries(samples)){
  const html=await readFile(join(root,'dist',record.url,'index.html'),'utf8');assert.match(html,/Sample|sample/);assert.match(html,/noindex/);assert.ok(html.includes(record.data.images[0].src));
 }
 assert.match(await readFile(join(root,'dist/blog',samples.blog.slug,'index.html'),'utf8'),/min read/);
 assert.doesNotMatch(await readFile(join(root,'dist/news/feed.xml'),'utf8'),/<item>/);
 assert.doesNotMatch(await readFile(join(root,'dist/sitemap.xml'),'utf8'),/<url>/);
 // Sample protection is stronger than the Draft checkbox and incoming metadata.
 const sampleSettings=await loadConfig(root,'news');await saveRecord(sampleSettings,existing(samples.news,{data:{...samples.news.data,draft:false,example:false,noindex:false,contentStatus:'approved'}}));
 await build(false);
 for(const record of Object.values(samples))await assert.rejects(readFile(join(root,'dist',record.url,'index.html')),{code:'ENOENT'});
 for(const [path,text]of snapshots){const {data}=parseMarkdown(text);if(path.startsWith('news/')&&data.contentStatus==='placeholder'){const url=data.permalink||`/news/${path.split('/').at(-1).slice(0,-3)}/`;const html=await readFile(join(root,'dist',url,'index.html'),'utf8');assert.match(html,/noindex/);}}
 const sitemap=await readFile(join(root,'dist/sitemap.xml'),'utf8');assert.doesNotMatch(sitemap,/sample-(news|events|blog|products)-entry/);
 assert.equal(JSON.parse(await readFile(join(root,'dist/oca-aes70-products/catalog.json'),'utf8')).length,79);
 for(const landing of ['news','blog','events-and-webinars'])assert.ok(await readFile(join(root,`dist/about-oca-alliance/${landing}/index.html`)));
 // A real draft is separate and needs explicit editorial approval.
 for(const key of ['news','events','blog']){
  const settings=await loadConfig(root,key),draft=await draftFromSample(settings,samples[key].slug);
  await saveRecord(settings,existing(draft,{data:{...draft.data,draft:false,contentStatus:'approved',title:`Approved ${key}`}}));
 }
 await build(false);
 for(const key of ['news','events','blog']){
  const slug=`${samples[key].slug}-draft`,page=await readFile(join(root,`dist/${key}/${slug}/index.html`),'utf8');assert.match(page,new RegExp(`Approved ${key}`));assert.doesNotMatch(page,/name="robots" content="noindex/);
  assert.match(await readFile(join(root,`dist/${key}/feed.xml`),'utf8'),new RegExp(`Approved ${key}`));
 }
 const legacyName=(await readdir(join(root,'src/news'))).find(name=>name.endsWith('.md')&&snapshots.get('news/'+name)&&parseMarkdown(snapshots.get('news/'+name)).data.contentStatus==='placeholder');
 const legacy=await readRecord(sampleSettings,legacyName.slice(0,-3));assert.deepEqual(legacy.dateOnly,['date']);
 const saved=await saveRecord(sampleSettings,existing(legacy,{body:legacy.body+'\nA reviewed test edit.\n'}));assert.equal(saved.data.date,legacy.data.date);assert.equal(saved.data.permalink,legacy.data.permalink);assert.equal(saved.data.contentStatus,'placeholder');
 // The engine invokes exactly the same site-owned plugins in preview mode.
 await writeFile(join(root,'engine-preview.config.mjs'),`import {scms} from '11ty-scms-engine';import catalogue from './tools/catalogue/plugin.mjs';import editorial from './tools/editorial/plugin.mjs';export default scms({plugins:[(c,s)=>catalogue(c,{...s,edit:true}),(c,s)=>editorial(c,{...s,edit:true})]});`);
 run([join(repo,'node_modules/@11ty/eleventy/cmd.cjs'),'--config=engine-preview.config.mjs','--output=engine-preview']);
 assert.match(await readFile(join(root,'engine-preview',samples.blog.url,'index.html'),'utf8'),/noindex/);
 assert.doesNotMatch(await readFile(join(root,'engine-preview/blog/feed.xml'),'utf8'),/<item>/);
 for(const [path,text]of snapshots)if(path!==`news/${legacyName}` && path!==`news/${samples.news.slug}.md`)assert.equal(hash(await readFile(join(root,'src',path))),hash(text),path);
});
