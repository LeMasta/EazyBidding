const {app,dialog}=require("electron");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"eb018-repro-"));
app.setPath("userData",root);
const proof=path.join(root,"旧版证明.txt");
fs.writeFileSync(proof,"旧版隔离证明");
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[proof]});
app.on("web-contents-created",(_,web)=>web.once("did-finish-load",async()=>{
 try{
  const result=await web.executeJavaScript(`(async()=>{
   const wait=async f=>{for(let i=0;i<150;i++){if(f())return;await new Promise(r=>setTimeout(r,30));}throw Error("等待界面超时")};
   await wait(()=>$("version").textContent==="v0.1.8");
   const files=await api.pickProof();
   const a=await api.save({line:"网络",product:"防火墙",content:"原参数 A",requirement:"检测报告",notes:"内部备注",stars:0},[files[0].index]);
   await load();
   $("tree").querySelector("[data-product]").click();
   await wait(()=>$("product").value==="防火墙" && state.rows[0]?.id===a.id);
   const evidence=[];
   for(const mode of ["浏览","勾选","编辑后关闭","仅 A 的搜索结果"]){
    const old=(await api.list("",{},false)).length;
    if(mode==="勾选") document.querySelector('[data-select="'+a.id+'"]').click();
    if(mode==="编辑后关闭"){
     document.querySelector('[data-edit="'+a.id+'"]').click();
     await wait(()=>$("detail").hidden===false);
     $("closeEditor").click();
     await wait(()=>$("detail").hidden);
    }
    if(mode==="仅 A 的搜索结果"){
     $("search").value="原参数 A";
     $("search").dispatchEvent(new Event("input"));
     await refresh();
     if(state.rows.length!==1||state.rows[0].id!==a.id)throw Error("搜索结果："+JSON.stringify(state.rows.map(x=>x.content)));
    }
    $("new").click();
    await wait(()=>$("detail").hidden===false);
    $("editForm").elements.content.value="新增 B "+mode;
    $("saveEdit").click();
    await wait(()=>$("detail").hidden);
    const rows=await api.list("",{},false);
    const original=rows.find(row=>row.id===a.id);
    const created=rows.find(row=>row.content==="新增 B "+mode);
    if(rows.length!==old+1||!created||created.id===a.id||JSON.stringify(original)!==JSON.stringify(a))throw Error(mode+"：旧记录发生变化");
    evidence.push({mode,before:old,after:rows.length,originalId:a.id,newId:created.id,searchAfter:$("search").value});
   }
   return evidence;
  })()`);
  const data=JSON.parse(fs.readFileSync(path.join(root,"library","library.json"),"utf8"));
  const file=data.rows.find(row=>row.content==="原参数 A").attachments[0].file;
  if(fs.readFileSync(path.join(root,"library","attachments",file),"utf8")!=="旧版隔离证明")throw Error("附件内容变化");
  fs.rmSync("release/acceptance-019/legacy-018.error",{force:true});
  fs.writeFileSync("release/acceptance-019/legacy-018.json",JSON.stringify(result,null,2));
  app.exit(0);
 }catch(e){fs.writeFileSync("release/acceptance-019/legacy-018.error",e.stack);app.exit(1);}
}));
require("../release/legacy-018/electron/main.cjs");
