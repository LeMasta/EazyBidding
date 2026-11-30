const {spawn}=require("node:child_process");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const exe=path.resolve("release/installed-019/EazyBidding.exe");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"eb-installed-"));
const fixture=fs.readFileSync("release/acceptance-019/fixture-path.txt","utf8").trim();
const profile=path.join(root,"profile");
fs.cpSync(fixture,path.join(profile,"library"),{recursive:true});
fs.cpSync(fixture,path.join(root,"EazyBidding","library"),{recursive:true});
const args=["--user-data-dir="+profile,"--remote-debugging-port=0"];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function run(){
 const marker=path.join(profile,"DevToolsActivePort");
 fs.rmSync(marker,{force:true});
 const child=spawn(exe,args,{windowsHide:true,env:{...process.env,APPDATA:root,LOCALAPPDATA:root}});
 let ws;
 try{
  for(let i=0;i<150&&!fs.existsSync(marker);i++)await sleep(50);
  const port=fs.readFileSync(marker,"utf8").split(/\r?\n/)[0];
  let page;
  for(let i=0;i<150&&!page;i++){
   page=(await (await fetch("http://127.0.0.1:"+port+"/json/list")).json()).find(p=>p.url.includes("index.html"));
   if(!page)await sleep(50);
  }
  await sleep(1000);
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej});
  const response=new Promise((res,rej)=>{
   const timer=setTimeout(()=>rej(Error("窗口验收超时")),12000);
   ws.onmessage=event=>{const msg=JSON.parse(event.data);if(msg.id===1){clearTimeout(timer);res(msg)}};
  });
  ws.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{returnByValue:true,awaitPromise:true,expression:`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    for(let i=0;i<100&&!document.getElementById("settingsVersion")?.textContent.startsWith("v");i++)await sleep(50);
    const rows=await eb.list("",{},false);
    const word=await eb.wordLayouts();
    const excel=await eb.excelFormats();
    const tasks=await eb.tasks();
    return {version:document.getElementById("settingsVersion").textContent,rows:rows.map(({id,content,stars,attachments})=>({id,content,stars,attachments})),taskLayout:tasks[0]?.layoutId,word:word.list.map(x=>x.name).sort(),excel:excel.map(x=>x.name).sort()};
  })()`}}));
  const reply=await response; if(reply.error)throw Error(JSON.stringify(reply.error)); const result=reply.result;
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
  const value=result.result.value;
  if(value.version!=="v0.1.9" || !value.rows.some(row=>row.content.includes("日志检索")&&row.stars===0&&row.attachments.length) ||
    !value.taskLayout || value.word.length!==2 || value.excel.length!==1)throw Error(JSON.stringify(value));
  return value;
 }finally{
   ws?.close();
   child.kill();
   if(child.exitCode===null)await new Promise(resolve=>child.once("exit",resolve));
 }
}
(async()=>{
 const first=await run();
 const second=await run();
 if(JSON.stringify(first)!==JSON.stringify(second))throw Error("重启前后数据不一致");
 fs.writeFileSync("release/acceptance-019/installed-restart.json",JSON.stringify({first,second},null,2));
})().catch(error=>{console.error(error);process.exitCode=1});


