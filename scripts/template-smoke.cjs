const {app,dialog}=require("electron");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const Excel=require("exceljs");
const Zip=require("adm-zip");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"eb019-"));
app.setPath("userData",root);
const evidence=path.resolve("release/acceptance-019");
fs.mkdirSync(evidence,{recursive:true});
const source=path.join(root,"source.xlsx");
const book=new Excel.Workbook();
book.addWorksheet("资料").addRows([["设备型号","技术指标","推荐"],["防火墙","访问控制\n日志检索",0]]);
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[selectedFile]});
let output;
let selectedFile=source;
dialog.showSaveDialog=async()=>({canceled:false,filePath:output});
app.on("web-contents-created",(_,web)=>{
  web.once("did-finish-load",async()=>{
    try{
      await book.xlsx.writeFile(source);
      const js=code=>web.executeJavaScript(code);
      const shot=async name=>fs.writeFileSync(path.join(evidence,name+".png"),(await web.capturePage()).toPNG());
      await js(`(async()=>{
        window.wait=async predicate=>{for(let i=0;i<150;i++){if(predicate())return;await new Promise(r=>setTimeout(r,30));}throw Error("界面等待超时")};
        await wait(()=>$("settingsVersion").textContent==="v0.1.9");
        window.entry=await api.create({line:"网络",product:"防火墙",category:"安全",content:"原参数",notes:"内部",stars:0});
        await load();
        $("tree").querySelector("[data-product]").click();
        await wait(()=>$("product").value==="防火墙");
        $("new").click();
        await wait(()=>$("saveEdit")?.textContent==="创建参数");
        $("editForm").elements.content.value="新参数";
        $("saveEdit").click();
        await wait(()=>$("detail").hidden);
        const rows=await api.list("",{},false);
        if(rows.length!==2 || rows.find(x=>x.id===entry.id).content!=="原参数")throw Error("创建覆盖了既有参数");
      })()`);
      await js(`(async()=>{
        const b=(await api.list("",{},false)).find(x=>x.id!==entry.id);
        document.querySelector('[data-edit="'+b.id+'"]').click();
        await wait(()=>$("saveEdit")?.textContent==="保存修改");
        $("editForm").elements.content.value="修改后的新参数";
        $("saveEdit").click();
        await wait(()=>$("detail").hidden);
        const rows=await api.list("",{},false);
        if(rows.length!==2 || rows.find(x=>x.id===entry.id).content!=="原参数" ||
           rows.find(x=>x.id===b.id).content!=="修改后的新参数") throw Error("编辑写入边界错误");
      })()`);
      await shot("参数库");
      await js(`(async()=>{ $("importNav").click(); await wait(()=>$("chooseImport").getClientRects().length);
        if(document.querySelector(".product-navigation").getClientRects().length)throw Error("产品目录仍占空间");
        $("manageExcelFormat").click();await wait(()=>$("excelFormatForm"));
        const form=$("excelFormatForm");form.elements.title.value="设备参数格式";
        ["product","content","stars"].forEach((value,index)=>{const select=form.querySelector("[data-column='"+index+"']");select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));});
        form.querySelector('button[value="save"]').click();
        for(let i=0;i<100;i++){if((await api.excelFormats()).length) break;await new Promise(r=>setTimeout(r,30));}
        if(!(await api.excelFormats()).length) throw Error($('message').textContent || '格式未保存');
      })()`);
      await shot("Excel列映射");
      output=path.join(evidence,"设备参数格式.xlsx");
      fs.rmSync(output,{force:true});
      await js(`$("excelFormatForm").querySelector('[value="export"]').click()`);
      for(let i=0;i<100;i++){
        try { if(new Zip(output).getEntry("xl/workbook.xml")) break; } catch {}
        await new Promise(r=>setTimeout(r,30));
      }
      const filled=new Excel.Workbook();
      await filled.xlsx.readFile(output);
      filled.getWorksheet("资料").addRow(["防火墙","访问控制\n日志检索",0]);
      selectedFile=path.join(evidence,"填写后的设备参数.xlsx");
      await filled.xlsx.writeFile(selectedFile);
      await js(`(async()=>{const previous=$("excelFormatForm");$("closeModal").click();$("manageExcelFormat").click();
        await wait(()=>$("modal").open && $("excelFormatForm")!==previous);
        const choice=$("excelFormatForm").elements.preset;
        choice.selectedIndex=1;choice.dispatchEvent(new Event("change",{bubbles:true})); if($("excelFormatError").textContent) throw Error(JSON.stringify({options:[...choice.options].map(o=>o.text),map:$("excelMapping").innerText,error:$("excelFormatError").textContent}));
      })()`);
      await js(`(async()=>{$("excelFormatForm").querySelector('[value="apply"]').click();await wait(()=>state.importRows.length===1 && !$("modal").open);
        if(state.importRows[0].stars!==0 || !state.importRows[0].content.includes(String.fromCharCode(10)))throw Error("Excel 换行或星级错误");
      })()`);
      await shot("导入校正");
      await js(`(async()=>{ $("previewNav").click();await wait(()=>$("manageWordLayout").getClientRects().length);
        $("manageWordLayout").click();await wait(()=>$("modal").open && $("wordLayoutForm"));
        const form=$("wordLayoutForm");form.elements.title.value="技术条款模板";form.elements.shade.checked=true;
      })()`);
      await shot("Word模板设计");
      await js(`(async()=>{$("wordLayoutForm").querySelector('[value="save"]').click();await wait(()=>!$("modal").open);window.firstLayout=$("custom").value.slice(7);
        $("manageWordLayout").click();await wait(()=>$("modal").open && $("wordLayoutForm"));const form=$("wordLayoutForm");form.elements.title.value="功能分类模板";form.elements.orientation.value="landscape";
        form.querySelector('[data-key="category"] input').click();form.querySelector('[value="copy"]').click();await wait(()=>!$("modal").open);window.secondLayout=$("custom").value.slice(7);
      })()`);
      for(const [name,layout] of [["技术条款","firstLayout"],["功能分类","secondLayout"]]){
        output=path.join(evidence,name+".docx");
        await js(`api.word({layoutId:${layout},title:"设备要求",rows:Array.from({length:42},(_,i)=>({product:"防火墙",category:"访问控制",content:("要求"+(i+1)+" ").repeat(i%2?100:10),requirement:"提供证明"}))})`);
        const xml=new Zip(output).readAsText("word/document.xml");
        if(!xml.includes("设备要求") || !xml.includes("w:tblHeader") || xml.includes("功能分类")!==(name==="功能分类"))throw Error("导出模板字段错误");
      }
      fs.rmSync(path.join(evidence,"error.txt"),{force:true});
      fs.writeFileSync(path.join(evidence,"result.txt"),"PASS: 创建保留原条目、非库页收回目录宽度、Excel 自定义映射与 0 星、两份 Word 导出 XML。\n");
      app.exit(0);
    }catch(e){fs.writeFileSync(path.join(evidence,"error.txt"),e.stack);app.exit(1);}
  });
});
require(process.env.EB_PACKAGED_ENTRY || "../electron/main.cjs");

