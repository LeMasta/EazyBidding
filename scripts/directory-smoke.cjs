const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "eb-directory-"));
const proof = path.join(fixture, "测试附件.txt");
fs.writeFileSync(proof, "虚构验收材料");
app.setPath("userData", fixture);
app.commandLine.appendSwitch("force-device-scale-factor", process.env.EB_NARROW ? "1.5" : "1");
require("electron").dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [proof] });
const evidence = process.env.EB_EVIDENCE || path.resolve("release");
fs.mkdirSync(evidence, { recursive: true });

app.on("web-contents-created", (_, web) => {
  web.once("did-finish-load", async () => {
    try {
      web.setBackgroundThrottling(false);
      web.getOwnerBrowserWindow().setSize(process.env.EB_NARROW ? 1050 : 1450, process.env.EB_NARROW ? 700 : 760);
      const evaluate = code => web.executeJavaScript(code);
      const capture = async name => {
        fs.writeFileSync(path.join(evidence, name + ".png"), (await web.capturePage()).toPNG());
      };
      await evaluate(`(async () => {
        window.verifyDirectory = {
          wait: async (predicate, description) => {
            for (let i = 0; i < 150; i++) {
              if (predicate()) return;
              await new Promise(resolve => setTimeout(resolve, 30));
            }
            throw Error(description);
          },
          click: (label, root = $('directoryView')) => {
            const button = [...root.querySelectorAll('button')].find(item =>
              item.textContent.trim() === label && item.getClientRects().length && !item.disabled);
            if (!button) throw Error('找不到可操作按钮 ' + label);
            button.click();
          },
          type: value => {
            const input = $('directoryInput');
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          },
          assert: (condition, description) => { if (!condition) throw Error(description); }
        };
        const { wait, assert } = verifyDirectory;
        await wait(() => $('settingsVersion').textContent .startsWith('v'), '版本未加载');
        $('new').click();
        await wait(() => $('firstProduct'), '没有空库入口');
        $('firstProduct').elements.line.value = '网络安全';
        $('firstProduct').elements.product.value = '下一代防火墙';
        $('firstProduct').querySelector('button[type=submit], button:not([type])').click();
        await wait(() => $('editForm'), '创建产品后没有恢复录入');
        assert($('editForm').elements.product.value === '下一代防火墙', '首个产品归属错误');
        await closeEditor();
        const files = await api.pickProof();
        await api.create({ line: '网络安全', product: '下一代防火墙', category: '访问控制',
          level: '重要参数', stars: 0, content: '支持按用户与应用配置访问控制策略', requirement: '需提供功能截图' }, [files[0].index]);
        await api.create({ line: '应急演练', product: '下一代防火墙', category: '访问控制', content: '支持演练环境的策略验证' });
        await api.create({ line: '网络安全', product: '流量采集平台', content: '支持本地流量采集' });
        await api.editCatalog({ field: 'level', names: ['基础参数'] });
        await load();
        document.querySelector('#tree [data-line="网络安全"][data-product="下一代防火墙"]').click();
        await wait(() => $('product').value === '下一代防火墙', '产品选择失败');
        $('search').value = '访问控制';
        $('search').dispatchEvent(new Event('input'));
        $('manageCatalog').click();
        await wait(() => $('directoryView').textContent.includes('下一代防火墙的功能分类'), '管理没有继承原产品');
      })()`);
      if (process.env.EB_NARROW) {
        await evaluate(`(() => {
          const { assert, click } = verifyDirectory;
          const visible = () => [...document.querySelectorAll('.directory-column')].filter(node => node.getClientRects().length);
          assert(visible().length === 1, '小窗口应只有一栏');
          click('产品线');
          assert(visible()[0].textContent.includes('应急演练'), '无法回到产品线');
          click('网络安全', visible()[0]);
          click('下一代防火墙', visible()[0]);
          assert(visible()[0].textContent.includes('访问控制'), '无法进入功能分类');
        })()`);
        await capture("directory-018-narrow");
      } else {
        await capture("directory-018-columns");
        await evaluate(`verifyDirectory.click('新建分类')`);
        await capture("directory-018-inline");
      }
      await evaluate(`(async () => {
        const { wait, click, type, assert } = verifyDirectory;
        if (!$('directoryInput')) click('新建分类');
        for (const name of ['入侵防护', '安全日志']) {
          if (!$('directoryInput')) click('新建分类');
          type(name);
          click('保存');
          await wait(() => !$('directoryInput'), '分类未保存 ' + name);
          assert([...document.querySelectorAll('.directory-item[aria-pressed=true]')].some(button => button.textContent === name), '未选中新分类');
        }
        const column = document.querySelector('.directory-column:last-child');
        click('新建分类', column);
        type('访问控制');
        click('保存');
        assert($('directoryError').textContent.includes('已有同名项'), '重复项未提示');
        click('取消');
        click('批量添加', column.isConnected ? column : document.querySelector('.directory-column:last-child'));
        const names = ['访问控制', '联动策略', '联动策略', '', ...Array.from({length:16}, (_, i) => '虚构功能分类 ' + (i + 1))];
        type(names.join(String.fromCharCode(10)));
        assert($('directorySubmit').textContent === '添加 17 个分类', '批量数量不正确');
        assert($('directoryPreview').textContent.includes('粘贴中重复'), '缺少重复状态');
        window.batchFixture = names.join(String.fromCharCode(10));
      })()`);
      if (!process.env.EB_NARROW) await capture("directory-018-batch");
      await evaluate(`(async () => {
        const { click, type, wait, assert } = verifyDirectory;
        click('取消');
        assert(!(await api.catalog()).some(row => row.category === '联动策略'), '取消仍写入');
        click('批量添加', document.querySelector('.directory-column:last-child'));
        type(batchFixture);
        click('添加 17 个分类');
        await wait(() => !$('directoryInput'), '未提交批量分类');
        click('改名', document.querySelector('.directory-column:last-child'));
        type('联动验证');
        click('保存');
        await wait(() => !$('directoryInput'), '分类未改名');
        click('删除', document.querySelector('.directory-column:last-child'));
        click('确认删除');
        await wait(() => !$('directoryForm'), '分类未删除');
        if (document.querySelector('.directory-column:nth-child(2)').getClientRects().length) {
          click('改名', document.querySelector('.directory-column:nth-child(2)'));
          type('下一代防火墙平台');
          click('保存');
          await wait(() => !$('directoryInput'), '同名产品未改名');
          const rows = await api.list();
          assert(rows.some(row => row.line === '应急演练' && row.product === '下一代防火墙' && row.category === '访问控制'), '跨产品线误改');
          assert(rows.some(row => row.line === '网络安全' && row.product === '下一代防火墙平台'), '目标产品条目未改名');
          click('改名', document.querySelector('.directory-column:nth-child(2)'));
          type('下一代防火墙');
          click('保存');
          await wait(() => !$('directoryInput'), '测试产品名未恢复');
        }
        click('返回参数库');
        await wait(() => !$('libraryView').hidden, '未回到参数库');
        assert($('search').value === '访问控制' && $('product').value === '下一代防火墙', '参数库上下文丢失');
        $('manageCatalog').click();
        await wait(() => !$('directoryView').hidden, '无法重进管理');
        click('参数级别');
        click('新增级别');
        type('关键参数');
        click('保存');
        await wait(() => !$('directoryInput'), '未保存级别');
      })()`);
      if (!process.env.EB_NARROW) await capture("directory-018-levels");
      await evaluate(`(async () => {
        const { click, type, wait, assert } = verifyDirectory;
        click('重要参数');
        click('改名');
        type('客户重点');
        click('保存');
        await wait(() => !$('directoryInput'), '未保存级别改名');
        click('1 条', [...document.querySelectorAll('.directory-row')].find(row => row.textContent.includes('客户重点')));
        assert($('directoryView').textContent.includes('支持按用户与应用配置访问控制策略'), '引用详情缺少正文');
        click('返回参数级别');
        click('删除');
        click('取消');
        assert((await api.list()).some(row => row.level === '客户重点'), '取消删除后引用改变');
        click('删除');
        $('directoryMigration').value = '基础参数';
        click('确认删除');
        await wait(() => !$('directoryForm'), '级别迁移未完成');
        const row = (await api.list()).find(item => item.line === '网络安全' && item.stars === 0 && item.attachments.length);
        assert(row?.level === '基础参数' && row.requirement === '需提供功能截图', '迁移丢失参数、附件或 0 星');
      })()`);
      fs.writeFileSync(path.join(evidence, process.env.EB_NARROW ? "directory-018-narrow.json" : "directory-018-wide.json"),
        JSON.stringify({ passed: true, fixture, scale: await evaluate("devicePixelRatio") }, null, 2));
      app.exit(0);
    } catch (error) {
      fs.writeFileSync(path.join(evidence, process.env.EB_NARROW ? "directory-018-narrow.error" : "directory-018-wide.error"), error.stack);
      app.exit(1);
    }
  });
});
require(process.env.EB_PACKAGED_ENTRY || "../electron/main.cjs");


