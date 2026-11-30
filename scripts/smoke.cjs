const { app, dialog } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eb-ui-smoke-"));
app.setPath("userData", dir);
const proofFiles = ["first.txt", "second.txt"].map(name => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, name);
  return file;
});
let proofPick = 0;
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [proofFiles[proofPick++]] });

app.on("web-contents-created", (_, web) => {
  web.setBackgroundThrottling(false);
  web.once("did-finish-load", async () => {
    try {
      const checks = await web.executeJavaScript(`(async()=>{
        const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error('界面操作超时');};
        const assert=(condition,text)=>{if(!condition)throw Error(text);};
        await wait(()=>$('settingsVersion').textContent.startsWith('v'));
        $('dataNav').click();
        await wait(() => !$('dataView').hidden);
        assert($('update').getClientRects().length > 0, '设置页缺少更新入口');
        $('tableText').value = 'large';
        $('tableText').dispatchEvent(new Event('change'));
        assert($('libraryView').classList.contains('large-table-text'), '字号未应用到参数表');
        assert(!document.documentElement.style.zoom, '设置不应缩放整页');
        await navigate('library');
        assert(document.querySelectorAll('#new').length === 1, '新增入口重复');
        $('new').click();
        await wait(() => !!$('firstProduct'));
        $('firstProduct').elements.line.value = '测试产品线';
        $('firstProduct').elements.product.value = '测试新增';
        $('firstProduct').requestSubmit();
        await wait(() => !$('detail').hidden);
        assert($('editForm').elements.product.value === '测试新增', '建好产品后没有接续新增');
        await closeEditor();
        const data=[
          {line:'网络安全',product:'下一代防火墙',category:'访问控制',content:'支持基于用户、应用与服务的访问控制策略，支持细粒度的安全策略配置。',requirement:'需提供功能截图',stars:3},
          {line:'网络安全',product:'下一代防火墙',category:'日志审计',content:'支持流量日志检索与报表导出，支持按时间、源地址和目的地址筛选。',requirement:'需提供产品功能说明',stars:3},
          {line:'网络安全',product:'下一代防火墙',category:'系统管理',content:'支持本地配置备份与恢复，支持管理员角色划分和操作审计。',stars:2},
          {line:'网络安全',product:'终端安全管理',category:'威胁检测',content:'支持恶意文件检测、处置记录查询与终端风险统计。',stars:3},
          {line:'基础设施',product:'核心交换机',content:'支持链路聚合与网络冗余，提供端口状态监测和告警能力。',stars:2},
          {line:'基础设施',product:'核心交换机',content:'支持统一管理与本地维护，支持配置文件导入导出。',stars:1}
        ];
        for(const r of data)await api.create(r);
        await load();
        await resetFilters();
        assert($('rows').querySelectorAll('[data-id]').length===6,'列表未显示已保存参数');
        const productButton = $('tree').querySelector('[data-product="下一代防火墙"]');
        productButton.click();
        await wait(() => $('listHeading').textContent === '下一代防火墙');
        $('new').click();
        await wait(() => !$('detail').hidden);
        assert($('editForm').elements.product.value === '下一代防火墙', '未继承当前产品');
        await closeEditor();
        $('rows').querySelector('[data-select]').click();
        const chosen=[...state.selected][0];
        $('search').value='不存在';await refresh();
        assert(state.selected.has(chosen),'筛选丢失多选状态');
        $('addToDoc').click();await wait(()=>state.docRows.length===1);
        assert(state.selected.size===0,'加入清单后未清理维护选择');
        await resetFilters();
        await openExistingParameter(state.all.find(r=>!r.deleted));
        const content=$('editForm').elements.content;const original=content.value;content.value='未保存的修改';content.dispatchEvent(new Event('input',{bubbles:true}));
        const closing=closeEditor();await wait(()=>$('modal').open);$('askCancel').click();await closing;
        assert(!$('detail').hidden,'取消放弃后编辑面板意外关闭');
        state.drawerDirty=false;await closeEditor();
        assert((await api.list('',{},false))[0].content===original,'未保存内容污染参数库');
        await openNewParameter();$('editForm').elements.line.value='测试产品线';$('editForm').elements.line.dispatchEvent(new Event('change'));$('editForm').elements.product.value='测试新增';$('editForm').elements.content.value='新增后保存测试';$('saveEdit').click();await wait(()=>state.all.some(r=>r.product==='测试新增'));
        await wait(()=>$('detail').hidden);
        $('new').click();
        await wait(() => !$('detail').hidden);
        $('editForm').elements.content.value = '连续选择附件验收';
        $('saveAndAttach').click();
        await wait(() => $('pendingProof').textContent.includes('first.txt'));
        $('saveAndAttach').click();
        await wait(() => $('pendingProof').textContent.includes('second.txt'));
        assert($('pendingProof').children.length === 2, '追加附件覆盖了首批');
        $('pendingProof').querySelector('button').click();
        $('saveEdit').click();
        await wait(() => $('detail').hidden);
        const proofRow = state.all.find(r => r.content === '连续选择附件验收');
        assert(proofRow.attachments.length === 1 && proofRow.attachments[0].name === 'second.txt', '附件保存结果错误');
        await api.trash([proofRow.id], true);
        await load();
        const created=state.all.find(r=>r.product==='测试新增');await api.trash([created.id],true);await load();
        await navigate('recycle');assert(state.rows.some(r=>r.id===created.id) && state.rows.every(r=>r.deleted),'回收站范围错误');await openExistingParameter(created);assert($('editForm').elements.content.disabled,'回收站仍可编辑');await closeEditor();
        await navigate('library');await resetFilters();
        await navigate('preview');assert(document.querySelectorAll('.previewCard').length===1,'文档清单未呈现');
        document.querySelector('[data-content]').value='仅用于当前文档';document.querySelector('[data-content]').dispatchEvent(new Event('input'));
        $('saveTask').click();await wait(()=>!!state.taskId);assert((await api.tasks()).length===1,'任务未保存');
        assert((await api.list('',{},false)).find(r=>r.id===chosen).content!=='仅用于当前文档','预览修改污染资料库');
        await navigate('import');state.importRows=[{product:'',content:'待校正参数',stars:1}];renderImport();assert($('confirmImport').disabled,'缺少产品时允许入库');
        state.importRows.push({product:'原产品',content:'保留归属',stars:0});
        renderImport();
        $('imports').querySelector('[data-select-import]').click();
        $('defaultProduct').value='导入测试产品';
        $('applySelected').click();
        assert(state.importRows[1].product === '原产品', '所选批量修改影响了未选行');
        state.importRows.pop();
        renderImport();
        $('defaultProduct').value='导入测试产品';$('applyDefaults').click();await wait(()=>!$('confirmImport').disabled);
        $('confirmImport').click();await wait(()=>state.view==='library');await wait(()=>state.importRows.length===0);await wait(()=>state.all.some(r=>r.product==='导入测试产品'));
        const imported=state.all.find(r=>r.product==='导入测试产品');await api.trash([imported.id],true);await load();await resetFilters();
        state.docRows=[];state.docDirty=false;state.taskId=null;updateDocCount();
        assert(document.documentElement.scrollWidth<=window.innerWidth,'界面横向溢出');
        return {checks:['空库/列表','筛选保留勾选','独立文档清单','未保存修改提示','表单保存','回收站只读','任务保存','预览编辑隔离','导入必填校验','校正后入库','窗口宽度'],rows:state.rows.length};
      })()`);
      const out = process.env.EB_SCREENSHOT;
      if (out) {
        web.getOwnerBrowserWindow().showInactive();
        await new Promise((r) => setTimeout(r, 500));
        await web.executeJavaScript(
          "navigate('library').then(()=>new Promise(r=>setTimeout(r,700)))",
        );
        fs.writeFileSync(out, (await web.capturePage()).toPNG());
        await web.executeJavaScript(
          "openExistingParameter(state.all.find(r=>!r.deleted)).then(()=>new Promise(r=>setTimeout(r,500)))",
        );
        fs.writeFileSync(
          out.replace(".png", "-editor.png"),
          (await web.capturePage()).toPNG(),
        );
        await web.executeJavaScript(
          "state.drawerDirty=false;closeEditor().then(()=>navigate('import')).then(()=>new Promise(r=>setTimeout(r,500)))",
        );
        fs.writeFileSync(
          out.replace(".png", "-import.png"),
          (await web.capturePage()).toPNG(),
        );
      }
      console.log(JSON.stringify(checks));
      app.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  });
});
require("../electron/main.cjs");
