import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {start} from './helpers.mjs';

test('withdrawn exam solution is inaccessible through old artifact, history, comparison and rollback', async t=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'fudan-private-exam-'));
 const app=await start(':memory:',{dataDir});
 t.after(async()=>{await app.close();fs.rmSync(dataDir,{force:true,recursive:true})});
 const admin=await app.register('试卷验收管理员');
 const page=(await app.call('/courses/topology/documents',{
  method:'POST',user:admin,body:{title:'测试试卷',tex:'撤下的解答',position:0},
 })).data.document;
 assert.ok(page?.id);
 const original='a'.repeat(64), rawBundle='b'.repeat(64), replacement='c'.repeat(64);
 for(const [key,contents] of [[original,'撤下的解答'],[rawBundle,'撤下的解答'],[replacement,'现行题面']]){
  const folder=path.join(dataDir,'markdown',key);
  fs.mkdirSync(path.join(folder,'public/books/page'),{recursive:true});
  fs.writeFileSync(path.join(folder,'.complete'),key);
  fs.writeFileSync(path.join(folder,'public/books/page/index.html'),contents);
 }
 const doc='/documents/'+page.id;
 app.db.prepare("UPDATE revisions SET render_mode='markdown',artifact=? WHERE document_id=?").run(original,page.id);
 const before=app.db.prepare('SELECT id,tex FROM revisions WHERE document_id=?').get(page.id);
 const beforeUrl=app.base+'/markdown/'+original+'/books/page/';
 assert.equal(await (await fetch(beforeUrl)).text(),before.tex);
 assert.equal((await app.call(doc+'/revisions/'+before.id)).data.revision.tex,before.tex);
 app.db.prepare("UPDATE documents SET version=2,tex='现行题面',render_mode='markdown',artifact=? WHERE id=?").run(replacement,page.id);
 const latest=app.db.prepare(`INSERT INTO revisions(document_id,version,title,tex,type,position,user_id,summary,created,
  parent_id,preamble,render_mode,artifact,archived)
  SELECT id,version,title,tex,type,position,?,'更换题面',updated,parent_id,preamble,render_mode,artifact,archived
  FROM documents WHERE id=?`).run(admin.id,page.id).lastInsertRowid;
 for(const key of [original,rawBundle]) app.db.prepare("INSERT INTO settings(key,value) VALUES(?,'1')").run('private-markdown:'+key);
 const blocked=[doc+'/revisions/'+before.id,doc+'/diff?from='+before.id,doc+'/diff?from=0&to='+before.id];
 for(const route of blocked){
  const result=await app.call(route);
  assert.equal(result.status,404);
  assert.doesNotMatch(JSON.stringify(result.data),/撤下的解答/);
 }
 for(const key of [original,rawBundle]){
  const folded='/markdown/%'+key.charCodeAt(0).toString(16)+key.slice(1)+'/books/page/';
  for(const url of ['/markdown/'+key+'/books/page/',folded])for(const method of ['GET','HEAD']){
   const result=await fetch(app.base+url,{method});
   assert.equal(result.status,404);
   assert.equal(result.headers.get('cache-control'),'no-store');
  }
 }
 assert.deepEqual((await app.call(doc+'/history')).data.revisions.map(r=>r.version),[2]);
 const groups=(await app.call(doc+'/history?daily=1')).data.groups;
 assert.deepEqual(groups.flatMap(g=>g.entries.map(r=>r.version)),[2]);
 assert.equal(groups[0].entries[0].previous_id,null);
 assert.equal((await app.call(doc+'/diff?from=0')).data.next.tex,'现行题面');
 const feed=(await app.call('/admin/recent',{user:admin})).data.changes.filter(x=>x.targetId===page.id);
 assert.deepEqual(feed,[]);
 const restore=await app.call(doc+'/restore',{method:'POST',user:admin,body:{version:2,revisionId:before.id}});
 assert.equal(restore.status,404);
 const undo=await app.call('/admin/recent/page/'+latest+'/undo',{method:'POST',user:admin,body:{reason:'测试撤销'}});
 assert.equal(undo.status,409);
 assert.equal(await (await fetch(app.base+'/markdown/'+replacement+'/books/page/')).text(),'现行题面');
 assert.equal(app.db.prepare('SELECT tex FROM revisions WHERE id=?').get(before.id).tex,before.tex);
});
