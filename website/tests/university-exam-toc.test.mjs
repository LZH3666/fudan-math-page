import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {isUniversityExamArtifact} from '../university-exam-toc.mjs';
import {readingHTML} from '../reader-layout.mjs';
import {start} from './helpers.mjs';

test('only active university mathematics exams and their exam descendants lose question contents',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE courses(id TEXT,subject TEXT,archived INTEGER); CREATE TABLE documents(id TEXT,course_id TEXT,title TEXT,parent_id TEXT,artifact TEXT,archived INTEGER)');
 db.exec("INSERT INTO courses VALUES ('math','university-math',0),('other','analysis',0),('closed','university-math',1)");
 const add=db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?)');
 add.run('home','math','微积分A1',null,'home',0);
 add.run('exam','math','2026秋期中考试','home','exam',0);
 add.run('parent','math','历年试卷','home',null,0);
 add.run('child','math','2024年','parent','child',0);
 add.run('notes','math','讲义','home','notes',0);
 add.run('revision','math','期末复习讲义','home','revision',0);
 add.run('revision-child','math','第一章','revision','revision-child',0);
 add.run('exam-notes','math','考前复习笔记','parent','exam-notes',0);
 add.run('foreign','other','2026期中考试',null,'foreign',0);
 add.run('archived','math','2026期末','home','archived',1);
 add.run('closed','closed','2026期末',null,'closed',0);
 add.run('cycle1','math','普通资料','cycle2','cycle',0);
 add.run('cycle2','math','普通资料','cycle1',null,0);
 for(const key of ['exam','child'])assert.equal(isUniversityExamArtifact(db,key),true,key);
 for(const key of ['notes','revision','revision-child','exam-notes','foreign','archived','closed','cycle','missing','home'])assert.equal(isUniversityExamArtifact(db,key),false,key);
 add.run('copy','math','2026秋期中考试','home','exam',0);
 assert.equal(isUniversityExamArtifact(db,'exam'),true);
 add.run('shared-lecture','other','2026秋期中考试',null,'exam',0);
 assert.equal(isUniversityExamArtifact(db,'exam'),false);
 db.prepare('UPDATE documents SET archived=1 WHERE id=?').run('shared-lecture');
 assert.equal(isUniversityExamArtifact(db,'exam'),true);
 add.run('shared-notes','math','讲义','home','exam',0);
 assert.equal(isUniversityExamArtifact(db,'exam'),false);
 db.close();
});
test('hiding question contents preserves exam text, navigation, and answer disclosure',()=>{
 const body='<body><nav>试卷目录</nav><aside class="toc-shell">卷内目录</aside><h2>第一题</h2><p>$x^2$</p><details><summary>查看解答</summary><p>答案</p></details></body>';
 const source='<html><head></head>'+body+'</html>';
 const styled=readingHTML(source,{hideExamContents:true});
 assert.match(styled,/\.toc-shell\{display:none!important\}/);
 assert.equal(styled.slice(styled.indexOf('<body>')),source.slice(source.indexOf('<body>')));
 assert.equal(readingHTML(styled,{hideExamContents:true}),styled);
 assert.doesNotMatch(readingHTML(source),/fudan-hide-exam-contents/);
});

test('the reader applies the active exam rule without a client flag',async t=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'fudan-exam-toc-'));
 const app=await start(':memory:',{dataDir});
 t.after(async()=>{await app.close();fs.rmSync(dataDir,{recursive:true,force:true})});
 const admin=await app.register('试卷目录测试');
 const {data}=await app.call('/courses/topology/documents',{
  method:'POST',user:admin,body:{title:'期中试卷',tex:'测试题面',position:0},
 });
 assert.ok(data.document?.id);
 const key='d'.repeat(64);
 app.db.prepare("UPDATE courses SET subject='university-math' WHERE id=?").run('topology');
 app.db.prepare('UPDATE documents SET artifact=? WHERE id=?').run(key,data.document.id);
 const output=path.join(dataDir,'markdown',key,'public','books','page');
 fs.mkdirSync(output,{recursive:true});
 fs.writeFileSync(path.join(output,'index.html'),'<html><head></head><body><aside class="toc-shell">题目目录</aside><h2>测试题面</h2></body></html>');
 const url=app.base+'/markdown/'+key+'/books/page/?readerLayout=1';
 const response=await fetch(url);
 assert.equal(response.status,200);
 const exam=await response.text();
 assert.match(exam,/id="fudan-hide-exam-contents"/);
 assert.match(exam,/<h2>测试题面<\/h2>/);
 app.db.prepare('UPDATE documents SET title=? WHERE id=?').run('讲义',data.document.id);
 assert.doesNotMatch(await (await fetch(url)).text(),/id="fudan-hide-exam-contents"/);
 assert.match(await (await fetch(url+'&hideExamContents=1')).text(),/id="fudan-hide-exam-contents"/);
});
