const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  session,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { Store } = require("./store.cjs");
const packages = require("./packages.cjs");
const { parse } = require("./import.cjs");
let store, win;
const handles = {};
function handle(name, fn) {
  handles[name] = fn;
  ipcMain.handle(name, async (e, ...args) => {
    if (e.sender !== win.webContents) throw Error("拒绝访问");
    try {
      return { ok: true, value: await fn(...args) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
}
async function savePath(name, ext) {
  return (
    await dialog.showSaveDialog(win, {
      defaultPath: name,
      filters: [{ name: ext, extensions: [ext] }],
    })
  ).filePath;
}
app.whenReady().then(() => {
  store = new Store(path.join(app.getPath("userData"), "library"));
  session.defaultSession.webRequest.onBeforeRequest((details, cb) =>
    cb({ cancel: /^https?:/i.test(details.url) }),
  );
  win = new BrowserWindow({
    autoHideMenuBar: true,
    width: 1460,
    height: 920,
    minWidth: 1050,
    minHeight: 700,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.removeMenu();
  win.loadFile(path.join(__dirname, "../ui/index.html"));
  handle("list", (q, f, deleted) => store.search(q, f, deleted));
  let pendingFiles = [];
  handle("clearProof", () => { pendingFiles = []; });
  handle("pickProof", async () => {
    const result = await dialog.showOpenDialog(win, { properties: ["openFile", "multiSelections"] });
    if (result.canceled) return null;
    const firstIndex = pendingFiles.length;
    pendingFiles.push(...result.filePaths);
    return result.filePaths.map((file, offset) => ({ index: firstIndex + offset, name: path.basename(file) }));
  });
  handle("create", (row, indices = []) => {
    if (!Array.isArray(indices) || indices.some(index => !Number.isInteger(index) || !pendingFiles[index]))
      throw Error("请重新选择证明材料");
    const result = store.create(row, [...new Set(indices)].map(index => pendingFiles[index]));
    pendingFiles = [];
    return result;
  });
  handle("update", (id, version, row) => store.update(id, version, row));
  handle("batch", (ids, c) => store.batch(ids, c));
  handle("trash", (ids, d) => store.trash(ids, d));
  handle("catalog", () => store.data.catalog || []);
  handle("editCatalog", ({ field, line, product, old, names, migration }) => {
    if (!["line", "product", "category", "level"].includes(field) ||
        !Array.isArray(names) || names.some(name => typeof name !== "string" || !name.trim()) ||
        (old !== undefined && names.length > 1)) throw Error("无效的目录操作");
    const catalog = store.data.catalog || [];
    const belongs = row => (field !== "product" || row.line === line) &&
      (field !== "category" || (row.line === line && row.product === product));
    const related = old === undefined ? [] : store.data.rows.filter(row => belongs(row) && row[field] === old);
    const saved = old === undefined ? [] : catalog.filter(row => belongs(row) && row[field] === old);
    if (field !== "level" && !names.length && (related.length || saved.some(row => row.category && field !== "category" || row.product && field === "line")))
      throw Error("请先迁移引用此项的参数或移除其下级目录");
    const value = names[0];
    const existing = new Set([...catalog, ...store.data.rows].filter(belongs).map(row => row[field]));
    if (names.some(name => name !== old && existing.has(name))) throw Error("当前范围已有同名项");
    if (field === "level" && !value && migration && (migration === old || !existing.has(migration)))
      throw Error("迁移目标级别不存在");
    const next = catalog.filter(row => !saved.includes(row) || value).map(row =>
      saved.includes(row) ? { ...row, [field]: value } : row);
    if (old === undefined || (value && !saved.length)) {
      for (const name of new Set(names)) next.push({
        ...(field === "product" || field === "category" ? { line } : {}),
        ...(field === "category" ? { product } : {}),
        [field]: name,
      });
    }
    const previous = store.data;
    const changed = new Set(related);
    store.data = { ...previous, catalog: next, rows: previous.rows.map(row =>
      changed.has(row) ? { ...row, [field]: value ?? migration ?? "" } : row) };
    try { store.flush(); }
    catch (error) { store.data = previous; throw error; }
  });
  handle("version", () => require("../package.json").version);
  handle("addFiles", async (id) => {
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile", "multiSelections"],
    });
    if (!r.canceled) for (const p of r.filePaths) store.addAttachment(id, p);
  });
  handle("removeFile", (id, aid) => store.removeAttachment(id, aid));
  handle("openFile", async (id, aid) => {
    const { file } = store.attachment(id, aid);
    const error = await shell.openPath(file);
    if (error) throw Error(error);
  });
  handle("image", (id, aid) => {
    const { file } = store.attachment(id, aid);
    const ext = path.extname(file).toLowerCase();
    const type = {
      ".png": "png",
      ".jpg": "jpeg",
      ".jpeg": "jpeg",
      ".gif": "gif",
      ".webp": "webp",
    }[ext];
    if (!type) return null;
    if (fs.statSync(file).size > 25 * 1024 * 1024)
      throw Error("图片过大，请用本地程序查看");
    return (
      "data:image/" +
      type +
      ";base64," +
      fs.readFileSync(file).toString("base64")
    );
  });
  let workbook;
  const excelFields = ["line","product","category","level","content","requirement","stars","notes","proof"];
  handle("excelFormats", () => store.data.excelFormats || []);
  handle("inspectExcel", async () => {
    const result = await dialog.showOpenDialog(win,{properties:["openFile"],filters:[{name:"Excel",extensions:["xlsx"]}]});
    if (result.canceled) return null;
    workbook = new (require("exceljs").Workbook)();
    await workbook.xlsx.readFile(result.filePaths[0]);
    return workbook.worksheets.map(sheet=>({name:sheet.name,rows:Array.from({length:Math.min(sheet.rowCount,100)},(_,i)=>
      Array.from({length:sheet.columnCount},(_,j)=>sheet.getRow(i+1).getCell(j+1).text))}));
  });
  function validateFormat(format) {
    const {mapping, headers, headerRow, sheet} = format;
    if (!sheet || !Number.isInteger(headerRow) || headerRow < 1 || !headers?.length ||
      !Object.values(mapping).includes("product") || !Object.values(mapping).includes("content") ||
      Object.values(mapping).some(key=>!excelFields.includes(key)) ||
      new Set(Object.values(mapping)).size !== Object.values(mapping).length ||
      Object.keys(mapping).some(index=>!headers[index]?.trim())) throw Error("请检查产品、参数内容及列映射");
  }
  handle("saveExcelFormat", format => {
    validateFormat(format);
    if (!format.name?.trim()) throw Error("请输入格式名称");
    const list = store.data.excelFormats || [];
    const saved = {...format,id:format.id || require("node:crypto").randomUUID()};
    store.data.excelFormats = [...list.filter(item=>item.id!==saved.id),saved];
    store.flush();
    return saved;
  });
  handle("useExcelFormat", format => {
    validateFormat(format);
    const sheet = workbook?.getWorksheet(format.sheet);
    if (!sheet) throw Error("请重新选择 Excel 工作簿");
    const entries = Object.entries(format.mapping);
    if (entries.some(([index])=>sheet.getRow(format.headerRow).getCell(Number(index)+1).text !== format.headers[index]))
      throw Error("表头已变化，请检查列映射");
    const rows = [];
    sheet.eachRow((row, number) => {
      if (number <= format.headerRow) return;
      const fields = entries.map(([index,key])=>[key,row.getCell(Number(index)+1).text]);
      if (fields.some(([,value])=>value.trim())) rows.push({...Object.fromEntries(fields),source:sheet.name+" · 第 "+number+" 行"});
    });
    return rows;
  });
  handle("exportExcelFormat", async format => {
    validateFormat(format);
    const file = await savePath(format.name+".xlsx","xlsx");
    if (!file) return false;
    const output = new (require("exceljs").Workbook)();
    const sheet = output.addWorksheet(format.sheet);
    sheet.getRow(format.headerRow).values = format.headers;
    sheet.getRow(format.headerRow).font = {bold:true};
    await output.xlsx.writeFile(file);
    return true;
  });
  handle("parse", async () => {
    const r = await dialog.showOpenDialog(win, {
      filters: [{ name: "Word / Excel", extensions: ["docx", "xlsx"] }],
      properties: ["openFile"],
    });
    return r.canceled ? null : parse(r.filePaths[0]);
  });
  handle("importRows", (rows) => {
    const valid = rows.map((r) => require("./store.cjs").clean(r));
    const before = structuredClone(store.data);
    try {
      for (const r of valid) store.create(r);
    } catch (e) {
      store.data = before;
      store.flush();
      throw e;
    }
    return valid.length;
  });
  handle("export", async (ids, options) => {
    const file = await savePath("EazyBidding-参数库.ebid", "ebid");
    if (file) packages.pack(store, file, ids, options);
    return !!file;
  });
  handle("backup", async () => {
    const file = await savePath("EazyBidding-完整备份.ebid", "ebid");
    if (file) packages.pack(store, file);
    return !!file;
  });
  let pending;
  handle("inspectPackage", async () => {
    const r = await dialog.showOpenDialog(win, {
      filters: [{ name: "EazyBidding 资料包", extensions: ["ebid"] }],
      properties: ["openFile"],
    });
    if (r.canceled) return null;
    const { data } = packages.read(r.filePaths[0]);
    pending = r.filePaths[0];
    return {
      total: data.rows.length,
      existing: data.rows.filter((r) =>
        store.data.rows.some((x) => x.id === r.id),
      ).length,
    };
  });
  handle("mergePackage", (mode) => {
    if (!pending) throw Error("请先选择资料包");
    packages.pack(store, path.join(store.dir, "before-import.ebid"));
    const n = packages.merge(store, pending, mode);
    pending = null;
    return n;
  });
  handle("restoreBackup", async () => {
    const r = await dialog.showOpenDialog(win, {
      filters: [{ name: "完整备份", extensions: ["ebid"] }],
      properties: ["openFile"],
    });
    if (r.canceled) return false;
    packages.read(r.filePaths[0]);
    packages.pack(store, path.join(store.dir, "before-restore.ebid"));
    packages.restore(store, r.filePaths[0]);
    return true;
  });
  handle("tasks", () => store.data.tasks);
  handle("saveTask", (task) => {
    const t = { ...task, id: task.id || require("node:crypto").randomUUID() };
    const i = store.data.tasks.findIndex((x) => x.id === t.id);
    if (i < 0) store.data.tasks.push(t);
    else store.data.tasks[i] = t;
    store.flush();
    return t;
  });
  handle("importTemplate", async () => {
    const file = await savePath("EazyBidding-参数导入模板.xlsx", "xlsx");
    if (!file) return false;
    await require("./import.cjs").writeImportTemplate(file);
    return true;
  });
  handle("excel", async (ids) => {
    const file = await savePath("参数库.xlsx", "xlsx");
    if (!file) return;
    const Excel = require("exceljs");
    const w = new Excel.Workbook();
    const s = w.addWorksheet("参数库");
    s.addRow([
      "序号",
      "产品线",
      "产品",
      "功能分类",
      "参数级别",
      "参数内容",
      "参数要求",
      "推荐指数",
      "备注",
    ]);
    store.data.rows
      .filter((r) => ids.includes(r.id))
      .forEach((r, i) =>
        s.addRow([
          i + 1,
          r.line,
          r.product,
          r.category,
          r.level,
          r.content,
          r.requirement,
          r.stars,
          r.notes,
        ]),
      );
    s.columns.forEach((c) => (c.width = 24));
    await w.xlsx.writeFile(file);
    return true;
  });
  handle("wordLayouts", () => ({list:store.data.wordLayouts || [],defaultId:store.data.wordDefault || ""}));
  handle("saveWordLayout", (layout, makeDefault) => {
    const allowed = ["no","product","category","level","content","requirement","notes","stars","attachments"];
    if (!layout.name?.trim() || !layout.columns?.length || layout.columns.some(col =>
      !allowed.includes(col.key) || !col.title?.trim() || !Number.isFinite(col.width) || col.width < 1 || col.width > 100) ||
      !Number.isFinite(layout.margin) || layout.margin < 1 || layout.margin > 4 ||
      !Number.isInteger(layout.size) || layout.size < 8 || layout.size > 24) throw Error("请检查模板名称、列和页面设置");
    const list = store.data.wordLayouts || [];
    if (layout.id && !list.some(item=>item.id===layout.id)) throw Error("模板不存在");
    const saved = {...layout,id:layout.id || require("node:crypto").randomUUID()};
    store.data.wordLayouts = [...list.filter(item=>item.id!==saved.id),saved];
    if (makeDefault) store.data.wordDefault = saved.id;
    store.flush();
    return saved.id;
  });
  handle("word", async (task) => {
    const file = await savePath((task.title || "招标参数") + ".docx", "docx");
    if (!file) return;
    const template = path.join(store.dir, "template.docx");
    if (task.custom && !fs.existsSync(template))
      throw Error("尚未设置自定义模板，请先导入模板，或选择标准参数表");
    if (task.custom) {
      const PizZip = require("pizzip");
      const Docxtemplater = require("docxtemplater");
      const doc = new Docxtemplater(new PizZip(fs.readFileSync(template)), {
        paragraphLoop: true,
        linebreaks: true,
      });
      doc.render({
        title: task.title,
        rows: task.rows.map((r, i) => ({ ...r, no: i + 1 })),
      });
      fs.writeFileSync(file, doc.getZip().generate({ type: "nodebuffer" }));
    } else {
      const {
        Document,
        Packer,
        Paragraph,
        Table,
        TableRow,
        TableCell,
        WidthType,
      } = require("docx");
      const fields = { no:"序号", product:"产品", category:"功能分类", level:"参数级别",
        content:"参数内容", requirement:"参数要求", notes:"内部备注", stars:"推荐指数", attachments:"证明材料文件名" };
      const config = (store.data.wordLayouts || []).find(item => item.id === task.layoutId);
      if (task.layoutId && !config) throw Error("输出模板不存在，请重新选择");
      const columns = config?.columns || ["no","product","content","requirement"].map((key, i) =>
        ({ key, title:fields[key], width:[7,18,50,25][i] }));
      const total = columns.reduce((sum, col) => sum + col.width, 0);
      const cell = (text, col, heading = false) => new TableCell({
        width: {size: col.width * 100 / total, type: WidthType.PERCENTAGE},
        shading: heading && config?.shade ? {fill:"DFEAF6"} : undefined,
        margins: {top:90,bottom:90,left:100,right:100},
        children: String(text ?? "").split(/\r?\n/).map(line => new Paragraph({
          children:[new (require("docx").TextRun)({text:line,bold:heading})],
        })),
      });
      const margin = (config?.margin || 2.54) * 567;
      const doc = new Document({
        styles:{default:{document:{run:{font:config?.font || "宋体",size:(config?.size || 11)*2}}}},
        sections:[{
          properties:{page:{size:{orientation:config?.landscape ? "landscape" : "portrait"},
            margin:{top:margin,bottom:margin,left:margin,right:margin}}},
          children:[
            new Paragraph({text:task.title || "招标技术参数",heading:"Heading1"}),
            new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[
              new TableRow({tableHeader:config?.repeat ?? true,children:columns.map(col=>cell(col.title,col,true))}),
              ...task.rows.map((row,index)=>new TableRow({children:columns.map(col=>cell(
                col.key==="no" ? index+1 : col.key==="attachments" ? (row.attachments || []).map(file=>file.name).join("、") : row[col.key], col))})),
            ]}),
          ],
        }],
      });
      fs.writeFileSync(file, await Packer.toBuffer(doc));
    }
    return true;
  });
  handle("wordTemplateSample", async () => {
    const file = await savePath("EazyBidding-Word输出模板示例.docx", "docx");
    if (!file) return false;
    const { Document, Packer, Paragraph } = require("docx");
    const children = [
      new Paragraph({ text: "{title}", heading: "Heading1" }),
      new Paragraph("{#rows}"),
      new Paragraph("{no}. {product}"),
      new Paragraph("{content}"),
      new Paragraph("{requirement}"),
      new Paragraph("{/rows}"),
    ];
    fs.writeFileSync(file, await Packer.toBuffer(new Document({ sections: [{ children }] })));
    return true;
  });
  handle("template", async () => {
    const r = await dialog.showOpenDialog(win, {
      filters: [{ name: "Word 模板", extensions: ["docx"] }],
      properties: ["openFile"],
    });
    if (!r.canceled) {
      const PizZip = require("pizzip");
      const Docxtemplater = require("docxtemplater");
      try {
        new Docxtemplater(new PizZip(fs.readFileSync(r.filePaths[0])), { paragraphLoop: true });
      } catch {
        throw Error("无法读取此 Word 输出模板。请确认文件为有效 .docx，并检查 {#rows} 与 {/rows} 是否成对。");
      }
      fs.copyFileSync(r.filePaths[0], path.join(store.dir, "template.docx"));
    }
    return !r.canceled;
  });
  let updateReady = false;
  handle("checkUpdate", async () => {
    if (!app.isPackaged)
      throw Error("开发模式不检查更新；安装版连接 GitHub Release");
    const { autoUpdater } = require("electron-updater");
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on("error", () => {});
    const result = await autoUpdater.checkForUpdates();
    return {
      available: !!result && result.updateInfo.version !== app.getVersion(),
      version: result?.updateInfo.version,
    };
  });
  handle("downloadUpdate", async () => {
    const { autoUpdater } = require("electron-updater");
    await autoUpdater.downloadUpdate();
    updateReady = true;
    return true;
  });
  handle("installUpdate", () => {
    if (!updateReady) throw Error("请先下载更新");
    packages.pack(store, path.join(store.dir, "before-update.ebid"));
    require("electron-updater").autoUpdater.quitAndInstall();
  });
});
app.on("window-all-closed", () => app.quit());
