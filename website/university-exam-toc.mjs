// Artifact URLs can be shared. Use the automatic rule only if every active
// page using this artifact is a university mathematics exam.
export function isUniversityExamArtifact(db,artifact){
 const pages=db.prepare('SELECT d.id,d.title,d.parent_id,d.course_id,c.subject FROM documents d JOIN courses c ON c.id=d.course_id WHERE d.artifact=? AND d.archived=0 AND c.archived=0').all(artifact);
 return pages.length>0&&pages.every(page=>{
  if(page.subject!=='university-math')return false;
  const byId=new Map(db.prepare('SELECT id,title,parent_id FROM documents WHERE course_id=? AND archived=0').all(page.course_id).map(x=>[x.id,x]));
  const seen=new Set();let current=page,exam=false;
  while(current&&!seen.has(current.id)){
   seen.add(current.id);
   const title=current.title||'';
   if(/讲义|笔记|复习|辅导|课件|提纲|习题|大纲|评分|评讲|说明|通知|安排/.test(title))return false;
   if(/试卷|试题|考试|期中|期末/.test(title))exam=true;
   current=byId.get(current.parent_id);
  }
  return exam;
 });
}
