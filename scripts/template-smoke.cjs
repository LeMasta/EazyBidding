const {app,dialog}=require("electron");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const Excel=require("exceljs");
const Zip=require("adm-zip");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"eb019-"));
app.setPath("userData",root);
app.commandLine.appendSwitch("force-device-scale-factor", process.env.EB_NARROW ? "1.5" : "1");
const evidence=path.resolve("release/acceptance-023");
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
      web.getOwnerBrowserWindow().setSize(process.env.EB_NARROW ? 1050 : 1450, process.env.EB_NARROW ? 700 : 800);
      const js=code=>web.executeJavaScript(code);
      const shot=async name=>!process.env.EB_SKIP_SCREENSHOTS && fs.writeFileSync(path.join(evidence,(process.env.EB_NARROW?"150-":"100-")+name+".png"),(await web.capturePage()).toPNG());
      await js(`(async()=>{
        window.wait=async predicate=>{for(let i=0;i<150;i++){if(predicate())return;await new Promise(r=>setTimeout(r,30));}throw Error("界面等待超时")};
        await wait(()=>$("settingsVersion").textContent==="v0.1.13");
        const toolbar = $("listHeading").closest(".panel-header");
        const table = $("rows").closest("table");
        const summary = toolbar.querySelector("summary");
        for (const expanded of [true, false]) {
          if (!$("productDirectory").hidden !== expanded) $("toggleProductDirectory").click();
          const toggle = $("toggleProductDirectory").getBoundingClientRect();
          const title = $("listHeading").getBoundingClientRect();
          if (toggle.right > title.left && title.right > toggle.left && toggle.bottom > title.top && title.bottom > toggle.top)
            throw Error("目录开关覆盖标题");
          const before = [toolbar.offsetHeight, table.getBoundingClientRect().top].join();
          summary.click();
          if (!summary.parentElement.open || before !== [toolbar.offsetHeight, table.getBoundingClientRect().top].join())
            throw Error("菜单打开改变了标题栏或表格位置");
          summary.click();
        }
        $("toggleProductDirectory").click();
        window.entry=await api.create({line:"网络",product:"防火墙",category:"安全",content:"原参数",notes:"内部",stars:0});
        await api.editCatalog({field:"product",line:"网络",names:["交换机"]});
        await load();
        $("tree").querySelector('[data-product]:not([data-product=""])').click();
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
      await js(`(async()=>{
        $("search").value="原参数";
        await refresh();
        $("new").click();
        await wait(()=>$("saveEdit")?.textContent==="创建参数" && !$("detail").hidden);
        $("editForm").elements.product.value="交换机";
        $("editForm").elements.product.dispatchEvent(new Event("change"));
        $("editForm").elements.content.value="跨产品新增";
        $("saveEdit").click();
        await wait(()=>$("detail").hidden);
        if($("product").value!=="防火墙" || $("search").value!=="原参数" ||
          state.rows.length!==1 || state.rows[0].id!==entry.id ||
          !(await api.list("",{},false)).some(row=>row.product==="交换机"&&row.content==="跨产品新增"))
          throw Error("新增改变了原产品范围或搜索条件");
      })()`);
      await js(`(async()=>{
        const toggle=$("toggleProductDirectory");
        toggle.click();
        await wait(()=>!$("productDirectory").getClientRects().length);
        toggle.click();
        await wait(()=>$("productDirectory").getClientRects().length);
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
      selectedFile=path.join(root,"检测报告.txt");
      fs.writeFileSync(selectedFile,"隔离验收附件");
      await js(`(async()=>{
        $("confirmImport").click();
        await wait(()=>state.all.some(row=>row.content.includes("日志检索")));
        $("library").click();
        await wait(()=>$("libraryView").getClientRects().length);
        const imported=state.all.find(row=>row.content.includes("日志检索"));
        $("tree").querySelector('[data-product="防火墙"][data-line=""]').click();
        await wait(()=>document.querySelector('[data-edit="'+imported.id+'"]'));
        document.querySelector('[data-edit="'+imported.id+'"]').click();
        await wait(()=>$("addFiles")?.getClientRects().length);
        $("addFiles").click();
        await wait(()=>$("files").textContent.includes("检测报告.txt"));
        $("closeEditor").click();
      })()`);
      await js(`(async()=>{ $("previewNav").click();await wait(()=>$("manageWordLayout").getClientRects().length);
        $("manageWordLayout").click();await wait(()=>state.view==="wordDesigner" && $("wordLayoutForm")?.getClientRects().length);
        const form=$("wordLayoutForm");form.elements.title.value="技术条款模板";form.elements.bodySize.value="15";
        form.elements.includeRequirements.checked=false;
        form.dispatchEvent(new Event("input"));
        const paper=$("wordLayoutPreview").querySelector(".tender-paper");
        if(paper.style.getPropertyValue("--page-size")!=="15" || paper.querySelector(".tender-requirement") ||
          paper.querySelector("table") || form.elements.shade) throw Error("招标条款预览未应用微调");
        form.elements.includeRequirements.checked=true;
        form.dispatchEvent(new Event("input"));
        if($("wordPreviewToggle").getClientRects().length) {
          $("wordPreviewToggle").click();
          await wait(()=>$("wordLayoutPreview").getClientRects().length);
        }
      })()`);
      await shot("Word模板设计");
      await js(`(async()=>{if(!$("wordLayoutForm").getClientRects().length){
        $("wordPreviewToggle").click();await wait(()=>$("wordLayoutForm").getClientRects().length);
      }})()`);
      await js(`(async()=>{$("wordLayoutForm").querySelector('[value="save"]').click();await wait(()=>state.view==="preview");window.firstLayout=$("custom").value.slice(7);
        $("manageWordLayout").click();await wait(()=>state.view==="wordDesigner" && $("wordLayoutForm")?.getClientRects().length);const form=$("wordLayoutForm");form.elements.title.value="紧凑条款模板";form.elements.bodySize.value="10";form.elements.includeRequirements.checked=false;form.querySelector('[value="copy"]').click();await wait(()=>state.view==="preview");window.secondLayout=$("custom").value.slice(7);
      })()`);
      for(const [name,layout] of [["标准招标参数",""],["技术条款","firstLayout"],["紧凑条款","secondLayout"]]){
        output=path.join(evidence,name+".docx");
        fs.rmSync(output,{force:true});
        await js(`(async()=>{
          $("custom").value=${layout ? '"layout:"+'+layout : '"default"'};
          $("title").value="设备要求";
          state.docRows=Array.from({length:42},(_,i)=>({product:i<21?"防火墙":"交换机",category:"访问控制",content:("要求"+(i+1)+" ").repeat(i%2?100:10),requirement:"提供证明"}));
          renderPreview();
          $("message").textContent=""; $("word").click();
          await wait(()=>$("message").textContent.includes("Word 文档已导出"));
        })()`);
        const xml=new Zip(output).readAsText("word/document.xml");
        if(!xml.includes("设备要求") || !xml.includes("交换机") || xml.includes("<w:tbl>") ||
          (xml.match(/<w:numPr>/g)||[]).length!==44 || xml.includes("提供证明")!==(name!=="紧凑条款"))
          throw Error("招标条款结构不正确");
        if(name==="标准招标参数" && (!xml.includes('w:left="1701"') || !xml.includes('w:top="1134"')))
          throw Error("标准模板页边距不匹配");
      }
      await js(`(async()=>{$("saveTask").click();await wait(()=>state.taskId);})()`);
      output=path.join(root,"完整备份.ebid");
      await js(`(async()=>{$("dataNav").click();await wait(()=>$("backup").getClientRects().length);
        $("backup").click();await wait(()=>$("message").textContent.includes("完整备份已保存"));})()`);
      selectedFile=output;
      await js(`(async()=>{
        const format=(await api.excelFormats())[0];
        await api.saveExcelFormat({...format,name:"备份之后改名"});
        const entries=await api.wordLayouts();
        await api.saveWordLayout({...entries.list[0],name:"备份之后改名"},false);
        $("restoreBackup").click();
        await wait(()=>$("askConfirm")?.getClientRects().length);
        $("askConfirm").click();
        await wait(()=>$("message").textContent.includes("完整备份已恢复"));
        if((await api.excelFormats())[0].name!=="设备参数格式" ||
           (await api.wordLayouts()).list.some(layout=>layout.name==="备份之后改名") ||
           !(await api.list("",{},false)).some(row=>row.attachments.some(file=>file.name==="检测报告.txt")))
          throw Error("备份未恢复模板或附件");
      })()`);
      fs.writeFileSync(path.join(evidence,"fixture-path.txt"),path.join(root,"library"));
      fs.rmSync(path.join(evidence,"error.txt"),{force:true});
      fs.writeFileSync(path.join(evidence,"result.txt"),"PASS: 跨产品新增保留浏览范围，Word 实时预览与两种模板导出通过，Excel 与备份回归通过。\n");
      app.exit(0);
    }catch(e){fs.writeFileSync(path.join(evidence,"error.txt"),e.stack);app.exit(1);}
  });
});
require(process.env.EB_PACKAGED_ENTRY || "../electron/main.cjs");
