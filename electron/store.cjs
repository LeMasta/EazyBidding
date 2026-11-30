const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const fields=['line','product','category','level','content','requirement','stars','notes'];
function clean(row){const r={}; for(const k of fields) r[k]=k==='stars'?Math.max(0,Math.min(3,Math.round(Number(row[k] === "" ? 1 : row[k] ?? 1) || 0))):String(row[k]??'').trim(); if(!r.product||!r.content)throw Error('产品和参数内容不能为空');return r;}
class Store{
 constructor(dir){this.dir=dir;fs.mkdirSync(path.join(dir,'attachments'),{recursive:true});this.file=path.join(dir,'library.json');this.data=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{schema:1,rows:[],tasks:[]};}
 flush(){const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(this.data,null,2));fs.renameSync(tmp,this.file);}
 create(row, sources = []) {
   if (Object.hasOwn(row, "id")) throw Error("创建参数不能指定已有记录");
   return this.writeRow(row, -1, sources);
 }
 update(id, version, row) {
   const index = this.data.rows.findIndex(item => item.id === id && !item.deleted);
   if (index < 0) throw Error("参数已删除，请返回列表");
   if (this.data.rows[index].version !== version) throw Error("参数已修改，请关闭后重新打开");
   return this.writeRow(row, index, []);
 }
 writeRow(row, index, sources) {
   const old = this.data.rows[index];
   const saved = {
     ...old, ...clean(row), id: old?.id || crypto.randomUUID(),
     attachments: [...(old?.attachments || [])],
     version: (old?.version || 0) + 1, updatedAt: new Date().toISOString(), deleted: false,
   };
   const copied = [];
   try {
     for (const source of sources) {
       const file = crypto.randomUUID() + path.extname(source);
       const destination = path.join(this.dir, "attachments", file);
       copied.push(destination);
       fs.copyFileSync(source, destination);
       saved.attachments.push({ id: crypto.randomUUID(), file, name: path.basename(source) });
     }
     if (old) this.data.rows[index] = saved;
     else this.data.rows.push(saved);
     try { this.flush(); }
     catch (error) {
       if (old) this.data.rows[index] = old;
       else this.data.rows.pop();
       throw error;
     }
     return saved;
   } catch (error) {
     for (const file of copied) fs.rmSync(file, { force: true });
     throw error;
   }
 }
 batch(ids,changes){const allowed=['line','product','category','level','stars'];const targets=this.data.rows.filter(r=>ids.includes(r.id));const patches=targets.map(r=>{const patch={};for(const k of allowed)if(changes[k]!==undefined)patch[k]=changes[k];return clean({...r,...patch});});targets.forEach((r,i)=>Object.assign(r,patches[i],{version:r.version+1,updatedAt:new Date().toISOString()}));this.flush();}
 trash(ids,deleted=true){this.data.rows.filter(r=>ids.includes(r.id)).forEach(r=>r.deleted=deleted);this.flush();}
 search(q='',filters={},deleted=false){const terms=q.toLocaleLowerCase().split(/\s+/).filter(Boolean);return this.data.rows.filter(r=>!!r.deleted===deleted&&Object.entries(filters).every(([k,v])=>!v||String(r[k])===String(v))&&terms.every(t=>fields.map(k=>r[k]).join(' ').toLocaleLowerCase().includes(t)));}
 addAttachment(id,source){const row=this.data.rows.find(r=>r.id===id);if(!row)throw Error('条目不存在');const file=crypto.randomUUID()+path.extname(source);fs.copyFileSync(source,path.join(this.dir,'attachments',file));row.attachments.push({id:crypto.randomUUID(),file,name:path.basename(source)});this.flush();}
 attachment(id,aid){const a=this.data.rows.find(r=>r.id===id)?.attachments.find(a=>a.id===aid);if(!a||path.basename(a.file)!==a.file)throw Error('附件不存在');return {a,file:path.join(this.dir,'attachments',a.file)};}
 removeAttachment(id,aid){const {file}=this.attachment(id,aid);const r=this.data.rows.find(r=>r.id===id);r.attachments=r.attachments.filter(a=>a.id!==aid);this.flush();if(!this.data.rows.some(r=>r.attachments.some(a=>path.join(this.dir,'attachments',a.file)===file)))fs.rmSync(file,{force:true});}
}
module.exports={Store,clean,fields};
