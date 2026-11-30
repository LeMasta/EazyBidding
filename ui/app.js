const $ = (id) => document.getElementById(id);
const api = window.eb;
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const state = {
  view: "library",
  all: [],
  rows: [],
  selected: new Set(),
  docRows: [],
  taskId: null,
  page: 1,
  size: 20,
  importRows: [],
  drawerDirty: false,
  docDirty: false,
  current: null,
  request: 0,
};
let messageTimer, searchTimer, modalResolve;
function toast(text, error = false) {
  $("message").textContent = text;
  $("message").classList.toggle("error", error);
  $("message").style.display = "block";
  clearTimeout(messageTimer);
  messageTimer = setTimeout(
    () => ($("message").style.display = "none"),
    error ? 8500 : 4000,
  );
}
function run(fn) {
  return Promise.resolve()
    .then(fn)
    .catch((e) => {
      toast(e.message, true);
    });
}
function action(id, fn) {
  $(id).onclick = (event) => run(() => fn(event));
}
async function busy(button, text, fn) {
  const old = button.textContent;
  button.disabled = true;
  button.textContent = text;
  try {
    return await fn();
  } finally {
    button.disabled = false;
    button.textContent = old;
  }
}
function modal(title, html) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = html;
  if (!$("modal").open) $("modal").showModal();
}
function closeModal() {
  $("modal").close();
  if (modalResolve) {
    modalResolve(false);
    modalResolve = null;
  }
}
function ask(title, text, label = "确认") {
  return new Promise((resolve) => {
    modalResolve = resolve;
    modal(
      title,
      `<p>${esc(text)}</p><div class="modal-actions"><button id="askCancel" class="button">取消</button><button id="askConfirm" class="button primary">${esc(label)}</button></div>`,
    );
    action("askCancel", closeModal);
    action("askConfirm", () => {
      modalResolve = null;
      $("modal").close();
      resolve(true);
    });
  });
}
action("closeModal", closeModal);
$("modal").addEventListener("cancel", (e) => {
  e.preventDefault();
  closeModal();
});
function setDrawer(open) {
  $("detail").hidden = !open;
  $("drawerBackdrop").hidden = !open;
  document.querySelector("main").inert = open;
  document.querySelector(".sidebar").inert = open;
}
function currentDeleted() {
  return state.view === "recycle";
}
function unique(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
}
function options(id, values, label) {
  const old = $(id).value;
  $(id).innerHTML =
    `<option value="">${label}</option>` +
    unique(values)
      .map((v) => `<option value="${esc(v)}">${esc(v)}</option>`)
      .join("");
  $(id).value = values.includes(old) ? old : "";
}
let catalogEntries = [];
function catalog() {
  const live = state.all.filter((r) => !r.deleted);
  const source = state.all.filter((r) => !!r.deleted === currentDeleted());
  if (!currentDeleted()) source.push(...catalogEntries);
  options(
    "line",
    source.map((r) => r.line),
    "全部产品线",
  );
  const lineRows = source.filter(
    (r) => !$("line").value || r.line === $("line").value,
  );
  options(
    "product",
    lineRows.map((r) => r.product),
    "全部产品",
  );
  const productRows = lineRows.filter(
    (r) => !$("product").value || r.product === $("product").value,
  );
  options(
    "category",
    productRows.map((r) => r.category),
    "全部功能分类",
  );
  options(
    "level",
    productRows.map((r) => r.level),
    "全部参数级别",
  );
  $("metricRows").textContent = live.length;
  $("libraryCount").textContent = live.length;
  $("metricProducts").textContent = unique(live.map((r) => r.product)).length;
  $("metricLines").textContent =
    unique(live.map((r) => r.line)).length + " 条产品线";
  $("metricFiles").textContent = live.reduce(
    (n, r) => n + r.attachments.length,
    0,
  );
  updateDocCount();
  const term = $("findProduct").value.trim().toLowerCase();
  const directoryRows = [...live, ...catalogEntries].filter((r) => [r.line, r.product].some((v) => v?.toLowerCase().includes(term)));
  const groups = unique(directoryRows.filter(r => r.line !== undefined || r.product).map((r) => r.line || "未分产品线"));
  $("tree").innerHTML = groups.length
    ? groups
        .map(
          (line) =>
            `<h5>${esc(line)}</h5>` +
            unique(
              directoryRows
                .filter((r) => (r.line || "未分产品线") === line)
                .map((r) => r.product),
            )
              .map(
                (product) =>
                  `<button data-product="${esc(product)}" data-line="${esc(line === "未分产品线" ? "" : line)}" class="${$("product").value === product && $("line").value === (line === "未分产品线" ? "" : line) ? "active" : ""}">${esc(product)}<span>${live.filter((r) => r.product === product && (r.line || "未分产品线") === line).length}</span></button>`,
              )
              .join(""),
        )
        .join("")
    : '<div class="tree-empty">添加或导入参数后，<br>这里会自动显示产品目录。</div>';
  $("tree")
    .querySelectorAll("button")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(async () => {
            if (!(await navigate("library"))) return;
            $("line").value = b.dataset.line;
            catalog();
            $("product").value = b.dataset.product;
            for (const id of ["search", "category", "level", "stars"]) $(id).value = "";
            state.page = 1;
            catalog();
            await refresh();
          })),
    );
}
async function load() {
  const [live, trash] = await Promise.all([
    api.list("", {}, false),
    api.list("", {}, true),
  ]);
  state.all = [...live, ...trash];
  state.selected = new Set(
    [...state.selected].filter((id) =>
      state.all.some((r) => r.id === id && !!r.deleted === currentDeleted()),
    ),
  );
  catalogEntries = await api.catalog();
  catalog();
  await refresh();
}
async function refresh() {
  const token = ++state.request;
  const filters = Object.fromEntries(
    ["line", "product", "category", "level", "stars"].map((k) => [
      k,
      $(k).value,
    ]),
  );
  const rows = await api.list($("search").value, filters, currentDeleted());
  if (token !== state.request) return;
  const sort = $("sort").value;
  rows.sort(
    sort === "stars"
      ? (a, b) => b.stars - a.stars
      : sort === "product"
        ? (a, b) => a.content.localeCompare(b.content, "zh-CN")
        : (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  );
  const products = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.line || "", row.product]);
    if (!products.has(key)) products.set(key, new Map());
    const groups = products.get(key);
    const category = row.category || "";
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(row);
  }
  state.groupedCategories = new Set();
  state.rows = [...products.entries()].flatMap(([key, groups]) => {
    const categories = [...groups.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, "zh-CN"));
    if (categories.length) state.groupedCategories.add(key);
    return [...categories, ""].flatMap(category => groups.get(category) || []);
  });
  state.page = Math.max(
    1,
    Math.min(state.page, Math.ceil(rows.length / state.size) || 1),
  );
  renderRows();
}
function visibleRows() {
  return state.rows.slice(
    (state.page - 1) * state.size,
    state.page * state.size,
  );
}
function renderRows() {
  const rows = visibleRows(),
    deleted = currentDeleted();
  const renderRow = (r) =>
    `<tr data-id="${esc(r.id)}" class="${state.selected.has(r.id) ? "selected" : ""}"><td class="check-col"><input type="checkbox" data-select="${esc(r.id)}" aria-label="选择 ${esc(r.product)} 参数" ${state.selected.has(r.id) ? "checked" : ""}></td><td><div class="excerpt">${esc(r.content)}</div></td><td>${esc(r.requirement || "—")}</td><td>${esc(r.level || "—")}</td><td><span class="stars">${"★".repeat(r.stars)}<span class="muted">${"☆".repeat(3 - r.stars)}</span></span></td><td><span class="attachment-count">${r.attachments.length ? r.attachments.length + " 份" : "—"}</span></td><td class="row-actions"><button data-edit="${esc(r.id)}">${deleted ? "查看" : "编辑"} →</button></td></tr>`;
  let previousProduct, previousCategory;
  $("rows").innerHTML = rows.map(row => {
    const key = JSON.stringify([row.line || "", row.product]);
    const newProduct = previousProduct !== key;
    const category = row.category || "";
    const productHeading = newProduct && !$("product").value
      ? `<tr class="parameter-product"><th colspan="7">${esc(row.product)} <small>${esc(row.line || "")}</small></th></tr>` : "";
    const categoryHeading = state.groupedCategories?.has(key) && (newProduct || previousCategory !== category)
      ? `<tr class="parameter-group"><th colspan="7">${esc(category || "未分类")}</th></tr>` : "";
    previousProduct = key;
    previousCategory = category;
    return productHeading + categoryHeading + renderRow(row);
  }).join("");
  for (const button of $("rows").querySelectorAll("[data-edit]")) {
    button.onclick = () => run(() => openExistingParameter(state.all.find(row => row.id === button.dataset.edit)));
  }
  $("rows")
    .querySelectorAll("[data-select]")
    .forEach(
      (el) =>
        (el.onchange = () => {
          el.checked
            ? state.selected.add(el.dataset.select)
            : state.selected.delete(el.dataset.select);
          renderRows();
        }),
    );
  $("stats").textContent = `${state.rows.length} 条参数`;
  $("listHeading").textContent = deleted
    ? "已删除的参数"
    : $("product").value || "全部参数";
  $("pageInfo").textContent =
    `${state.page} / ${Math.max(1, Math.ceil(state.rows.length / state.size))}`;
  $("prevPage").disabled = state.page === 1;
  $("nextPage").disabled = state.page * state.size >= state.rows.length;
  $("empty").hidden = state.rows.length > 0;
  if (!state.rows.length) {
    const hasData = state.all.some((r) => !!r.deleted === deleted);
    $("empty").innerHTML =
      `<div class="empty-symbol">${deleted ? "♧" : "▤"}</div><h3>${deleted ? "回收站为空" : hasData ? "没有找到匹配的参数" : "从第一条参数开始"}</h3><p>${deleted ? "删除的参数会保留在这里，需要时可勾选恢复。" : hasData ? "试试其他关键词，或清空筛选条件。" : "手动维护产品参数，或从已有 Word / Excel 资料中批量导入。"}</p>${deleted ? "" : hasData ? '<button id="emptyReset" class="button">清空筛选</button>' : '<button id="emptyNew" class="button primary">＋ 新增参数</button><button id="emptyImport" class="button">导入现有资料</button>'}`;
    if ($("emptyNew")) action("emptyNew", () => openNewParameter());
    if ($("emptyImport")) action("emptyImport", () => navigate("import"));
    if ($("emptyReset")) action("emptyReset", resetFilters);
  }
  $("selectionBar").hidden = !state.selected.size;
  $("selected").textContent = `已选择 ${state.selected.size} 条`;
  $("all").checked =
    rows.length > 0 && rows.every((r) => state.selected.has(r.id));
  $("all").indeterminate =
    rows.some((r) => state.selected.has(r.id)) && !$("all").checked;
  for (const id of ["addToDoc", "batch", "trash"]) $(id).hidden = deleted;
  $("restore").hidden = !deleted;
  $("generate").hidden = deleted || documentPicking;
  $("new").hidden = deleted;
  $("generate").disabled = !state.selected.size;
  $("backToLibrary").hidden = !state.docRows.length;
  $("addToDoc").textContent = documentPicking ? `添加 ${state.selected.size} 条并返回文档` : "加入文档清单";
  $("clear").hidden = !["search", "category", "level", "stars"].some(id => $(id).value);
  $("pageInfo").parentElement.hidden = state.rows.length <= state.size;
  $("search").placeholder = $("product").value ? "搜索当前产品的参数" : "搜索全部参数";
}
async function resetFilters() {
  for (const k of ["search", "category", "level", "stars"])
    $(k).value = "";
  state.page = 1;
  catalog();
  await refresh();
}
const viewInfo = {
  library: "参数库", recycle: "回收站", import: "导入中心",
  preview: "文档工作台", wordDesigner: "Word 输出模板设计", directory: "资料库管理", data: "设置",
};
let libraryScroll = 0;
let documentPicking = false;
let documentScroll = 0;
const directoryPanel = $("productDirectory");
const resize = $("directoryResize");
function setDirectoryWidth(width) {
  const bounded = Math.min(390, Math.max(180, width));
  directoryPanel.style.flexBasis = bounded + "px";
  localStorage.setItem("directoryWidth", bounded);
}
setDirectoryWidth(Number(localStorage.getItem("directoryWidth")) || 218);
resize.onpointerdown = event => resize.setPointerCapture(event.pointerId);
resize.onpointermove = event => {
  if (resize.hasPointerCapture(event.pointerId))
    setDirectoryWidth(event.clientX - directoryPanel.getBoundingClientRect().left);
};
resize.onkeydown = event => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  setDirectoryWidth(directoryPanel.offsetWidth + (event.key === "ArrowLeft" ? -12 : 12));
};
async function pickDocumentParameters() {
  documentScroll = document.querySelector("main").scrollTop;
  if (await navigate("library")) {
    documentPicking = true;
    state.selected.clear();
    renderRows();
  }
}
action("toggleProductDirectory", () => {
  const panel = $("productDirectory");
  panel.hidden = !panel.hidden;
  const toggle = $("toggleProductDirectory");
  toggle.setAttribute("aria-expanded", String(!panel.hidden));
  toggle.textContent = panel.hidden ? "选择产品" : "收起产品目录";
  resize.hidden = panel.hidden;
});
async function navigate(view) {
  if (state.view === "wordDesigner" && view !== "wordDesigner" && state.wordLayoutDirty &&
      !(await ask("放弃模板修改？", "当前模板有未保存的修改。", "放弃修改"))) return false;
  if (state.view === "directory" && !leaveDirectoryEdit()) return false;
  if (!(await closeEditor())) return false;
  const main = document.querySelector("main");
  if (state.view === "library" && view !== "library") libraryScroll = main.scrollTop;
  const switchedTrash = currentDeleted() !== (view === "recycle");
  if (view !== "library") documentPicking = false;
  state.view = view;
  document.body.dataset.view = view;
  for (const [key, id] of Object.entries({
    library: "libraryView",
    recycle: "libraryView",
    import: "importView",
    preview: "previewView",
    wordDesigner: "wordDesignerView",
    data: "dataView",
    directory: "directoryView",
  }))
    if (key !== "recycle")
      $(id).hidden = key !== (view === "recycle" ? "library" : view);
  document
    .querySelectorAll(".nav")
    .forEach((b) => b.classList.toggle("active", b.dataset.view === (view === "wordDesigner" ? "preview" : view)));
  const heading = viewInfo[view];
  $("heading").textContent = heading;
  $("breadcrumb").textContent = heading;
  $("headerActions").hidden = view !== "library";
  $("metrics").hidden = view === "recycle";
  if (switchedTrash) {
    state.selected.clear();
    await resetFilters();
  }
  if (view === "import" && !state.importRows.length) {
    $("doneStep").classList.remove("active");
    $("reviewStep").classList.remove("active");
  }
  if (view === "preview") {
    await loadWordLayouts($("custom").value === "default" ? undefined : $("custom").value);
    renderPreview();
    await tasks();
  }
  if (view === "library" || view === "recycle") {
    catalog();
    await refresh();
  }
  main.scrollTop = view === "library" ? libraryScroll : 0;
  return true;
}
for (const [id, view] of Object.entries({
  library: "library",
  recycle: "recycle",
  importNav: "import",
  import: "import",
  previewNav: "preview",
  openDoc: "preview",
  dataNav: "data",
}))
  action(id, () => navigate(view));
action("backToLibrary", pickDocumentParameters);
action("clear", resetFilters);
action("unselect", () => {
  state.selected.clear();
  renderRows();
});
$("search").oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.page = 1;
    run(refresh);
  }, 160);
};
for (const id of ["line", "product", "category", "level", "stars", "sort"])
  $(id).onchange = () =>
    run(async () => {
      state.page = 1;
      if (id === "line") {
        $("product").value = "";
        $("category").value = "";
      }
      if (id === "product") $("category").value = "";
      catalog();
      await refresh();
    });
$("all").onchange = (e) => {
  visibleRows().forEach((r) =>
    e.target.checked ? state.selected.add(r.id) : state.selected.delete(r.id),
  );
  renderRows();
};
action("prevPage", () => {
  state.page--;
  renderRows();
});
action("nextPage", () => {
  state.page++;
  renderRows();
});
function ids() {
  if (!state.selected.size) throw Error("请先勾选参数条目");
  return [...state.selected];
}
const labels = {
  line: "产品线",
  product: "产品名称",
  category: "功能分类",
  level: "参数级别",
  content: "参数内容",
  requirement: "参数要求",
  stars: "推荐指数",
  notes: "内部备注",
};
function field(key, value = "", required = false) {
  const text = ["content", "requirement", "notes"].includes(key);
  return `<label class="field">${labels[key]} ${required ? '<span class="required">*</span>' : ""}${key === "stars" ? `<select name="stars">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${Number(value) === n ? "selected" : ""}>${"★".repeat(n)} ${n}星</option>`).join("")}</select>` : text ? `<textarea class="${key === "content" ? "content-input" : ""}" name="${key}" ${required ? "required" : ""} placeholder="${key === "requirement" ? "例如：需提供证书或检测报告" : key === "notes" ? "仅供内部维护，不默认写入文档" : "输入完整的技术参数条款"}">${esc(value)}</textarea>` : `<input name="${key}" value="${esc(value)}" ${required ? "required" : ""} list="suggest-${key}" placeholder="${required ? "填写或选择产品名称" : "可选，支持直接输入"}">`}</label>`;
}
async function closeEditor() {
  if ($("detail").hidden) return true;
  if (
    state.drawerDirty &&
    !(await ask(
      "放弃本次修改？",
      "尚未保存的内容将丢失，参数库原文不会改变。",
      "放弃修改",
    ))
  )
    return false;
  setDrawer(false);
  await api.clearProof();
  state.drawerDirty = false;
  return true;
}
function openNewParameter(draft) {
  return renderParameterForm("create", draft);
}
function openExistingParameter(row) {
  if (!row) throw Error("参数已删除，请刷新列表");
  return renderParameterForm("update", row);
}
async function renderParameterForm(mode, row) {
  if (!(await closeEditor())) return;
  const r = row || {
    line: $("line").value,
    product: $("product").value,
    category: $("category").value,
    stars: 0,
  };
  const entries = [...state.all.filter(row => !row.deleted || row.id === r.id), ...catalogEntries];
  if (!entries.some(row => row.product)) {
    modal("建立首个产品", `<form id="firstProduct">
      <label class="field">产品线<input name="line" required></label>
      <label class="field">产品名称<input name="product" required></label>
      <button class="button primary">建立产品并继续</button>
    </form>`);
    $("firstProduct").onsubmit = event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      const line = data.line.trim(), product = data.product.trim();
      run(async () => {
        if (!line || !product) throw Error("请输入产品线和产品名称");
        await api.editCatalog({ field: "product", line, names: [product] });
        closeModal();
        await load();
        await openNewParameter({ line, product, stars: 0 });
      });
    };
    return;
  }
  function catalogField(key) {
    return `<label class="field">${labels[key]}<select name="${key}" ${key === "product" ? "required" : ""}></select></label>`;
  }
  state.current = r;
  state.drawerDirty = false;
  const readonly = currentDeleted() && mode === "update";
  $("detail").innerHTML =
    `<div class="drawer-heading"><div><h2>${readonly ? "已删除的参数" : mode === "update" ? "编辑参数" : "新增参数"}</h2></div><button id="closeEditor" class="icon-button" aria-label="关闭编辑面板">×</button></div><form id="editForm">${mode === "create" ? '<div class="proof-command"><button type="button" id="saveAndAttach" class="button small">添加证明材料</button><ul id="pendingProof"></ul></div>' : ""}<div class="drawer-body"><section class="form-section"><details ${r.product ? "" : "open"}><summary>归属 · ${[r.line, r.product, r.category].filter(Boolean).map(esc).join(" › ") || "请选择产品"} · 更改归属</summary><div class="form-grid">${["line", "product", "category"].map(catalogField).join("")}</div></details></section><section class="form-section"><div class="form-section-title">参数与要求</div>${field("content", r.content, true)}${field("requirement", r.requirement)}<div class="form-grid">${catalogField("level")}${field("stars", r.stars)}</div><details><summary>内部备注</summary>${field("notes", r.notes)}</details></section><section class="form-section"><div class="form-section-title">证明材料</div>${mode === "update" ? `<button type="button" id="addFiles" class="button small" ${readonly ? "disabled" : ""}>＋ 添加文件</button><div id="files"></div>` : ""}</section></div><div class="drawer-footer">${mode === "update" && !readonly ? '<button type="button" id="copy" class="text-button">复制为新参数</button>' : ""}<div class="spacer"></div><button type="button" id="cancelEdit" class="button">${readonly ? "关闭" : "取消"}</button>${readonly ? "" : `<button id="saveEdit" class="button primary">${mode === "create" ? "创建参数" : "保存修改"}</button>`}</div></form>`;
  const form = $("editForm");
  function fill(key, values, selected, empty) {
    const select = form.elements[key];
    select.innerHTML = `<option value="">${empty}</option>` + unique(values)
      .map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join("");
    select.value = selected || "";
    if (select.selectedIndex < 0) select.value = "";
  }
  function fillCategories(selected = "") {
    fill("category", entries.filter(row => (row.line || "") === form.elements.line.value &&
      row.product === form.elements.product.value).map(row => row.category), selected, "无分类");
  }
  function fillProducts(selected = "", category = "") {
    fill("product", entries.filter(row => (row.line || "") === form.elements.line.value)
      .map(row => row.product), selected, "请选择产品");
    fillCategories(category);
  }
  fill("line", entries.map(row => row.line), r.line, "未分产品线");
  fill("level", entries.map(row => row.level), r.level, "未指定");
  fillProducts(r.product, r.category);
  form.elements.line.onchange = () => fillProducts();
  form.elements.product.onchange = () => fillCategories();
  setDrawer(true);
  action("closeEditor", closeEditor);
  action("cancelEdit", closeEditor);
  form.oninput = () => { state.drawerDirty = true; };
  let pending = [];
  let submitting = false;
  const save = async () => {
    if (submitting || !form.reportValidity()) return;
    const data = Object.fromEntries(new FormData($("editForm")));
    if (!data.product.trim() || !data.content.trim())
      throw Error("产品名称和参数内容不能为空");
    submitting = true;
    try { await busy($("saveEdit"), "保存中…", async () => {
      const saved = mode === "create"
        ? await api.create(data, pending.map(file => file.index))
        : await api.update(r.id, r.version, data);
      state.drawerDirty = false;
      await load();
      form.onsubmit = event => event.preventDefault();
      setDrawer(false);
      const locate = () => {
        const index = state.rows.findIndex(row => row.id === saved.id);
        if (index < 0) return false;
        state.page = Math.floor(index / state.size) + 1;
        renderRows();
        const row = document.querySelector(`[data-id="${CSS.escape(saved.id)}"]`);
        row?.scrollIntoView({block: "nearest"});
        row?.classList.add("just-saved");
        return true;
      };
      toast(mode === "create" ? "已创建参数" : "已保存修改");
      if (mode === "create" && !locate()) {
        const button = document.createElement("button");
        button.className = "text-button";
        button.textContent = "查看新条目";
        button.onclick = () => run(async () => {
          $("line").value = saved.line || "";
          catalog();
          $("product").value = saved.product;
          await resetFilters();
          locate();
        });
        $("message").append(" ", button);
      }
    }); } finally { submitting = false; }
  };
  if (readonly) {
    $("editForm")
      .querySelectorAll("input,select,textarea")
      .forEach((el) => (el.disabled = true));
    $("editForm").onsubmit = (e) => e.preventDefault();
  } else {
    $("editForm").onsubmit = (e) => {
      e.preventDefault();
      run(save);
    };
    if (mode === "update")
      action("copy", async () => {
        const data = Object.fromEntries(new FormData($("editForm")));
        if (
          state.drawerDirty &&
          !(await ask(
            "复制当前内容？",
            "复制当前字段。请在新参数中添加证明材料。",
            "继续复制",
          ))
        )
          return;
        state.drawerDirty = false;
        await openNewParameter(data);
      });
  }
  if (mode === "create") {
    const renderPending = () => {
      $("pendingProof").innerHTML = pending.map(file =>
        `<li>${esc(file.name)} <button type="button" class="text-button" data-remove-proof="${file.index}">移除</button></li>`
      ).join("");
      for (const button of $("pendingProof").querySelectorAll("[data-remove-proof]")) {
        button.onclick = () => {
          pending = pending.filter(file => file.index !== Number(button.dataset.removeProof));
          renderPending();
        };
      }
    };
    action("saveAndAttach", async () => {
      const names = await api.pickProof();
      if (!names) return;
      pending.push(...names);
      state.drawerDirty = true;
      renderPending();
    });
  }

  if (mode === "update") {
    renderFiles(r, readonly);
    if (!readonly)
      action("addFiles", async () => {
        if (state.drawerDirty) throw Error("请先保存文字修改，再添加证明材料");
        await api.addFiles(r.id);
        await load();
        state.drawerDirty = false;
        await openExistingParameter(state.all.find((x) => x.id === r.id));
      });
  }
  setTimeout(() => $("editForm").querySelector(r.product ? "[name=content]" : "[name=product]")?.focus(), 20);
}
function renderFiles(row, readonly) {
  $("files").innerHTML = row.attachments.length
    ? row.attachments
        .map(
          (a) =>
            `<div class="attachment"><button type="button" class="attachment-name" data-file="${esc(a.id)}">${esc(a.name)}</button>${readonly ? "" : `<button type="button" class="icon-button" data-remove="${esc(a.id)}" title="移除附件">×</button>`}</div>`,
        )
        .join("")
    : '<div class="attachment-empty">暂无证明材料</div>';
  $("files")
    .querySelectorAll("[data-file]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(async () => {
            const data = await api.image(row.id, b.dataset.file);
            if (!data) return api.openFile(row.id, b.dataset.file);
            modal(
              "证明材料",
              '<p>拖动滑块缩放；双击图片用本地程序查看。</p><input id="zoom" type="range" min="50" max="300" value="100" aria-label="图片缩放"><div class="imageViewport"><img id="proof" alt="证明材料"></div>',
            );
            $("proof").src = data;
            $("zoom").oninput = () => {
              $("proof").style.width = $("zoom").value + "%";
              $("proof").style.maxWidth = "none";
              $("proof").style.maxHeight = "none";
            };
            $("proof").ondblclick = () =>
              run(() => api.openFile(row.id, b.dataset.file));
          })),
    );
  $("files")
    .querySelectorAll("[data-remove]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(async () => {
            if (state.drawerDirty) throw Error("请先保存文字修改，再移除附件");
            if (
              await ask("移除证明材料？", "仅移除当前条目的这个附件。", "移除")
            ) {
              await api.removeFile(row.id, b.dataset.remove);
              await load();
              await openExistingParameter(state.all.find((x) => x.id === row.id));
            }
          })),
    );
}
action("new", () => openNewParameter());
action("drawerBackdrop", closeEditor);
action("trash", async () => {
  const selected = ids();
  if (
    await ask(
      "移入回收站？",
      `将 ${selected.length} 条参数移入回收站。可随时恢复，证明材料一并保留。`,
      "移入回收站",
    )
  ) {
    await api.trash(selected, true);
    state.selected.clear();
    await load();
    toast("已移入回收站");
  }
});
action("restore", async () => {
  await api.trash(ids(), false);
  state.selected.clear();
  await load();
  toast("参数已恢复到资料库");
});
action("batch", () => {
  ids();
  modal(
    "批量修改参数",
    `<p>已选择 ${state.selected.size} 条。勾选需要修改的字段，再填写新值；未勾选字段不改变。</p><form id="batchForm">${["line", "product", "category", "level", "stars"].map((k) => `<label class="option-row"><input type="checkbox" data-enable="${k}"><span>${labels[k]}</span>${k === "stars" ? '<select name="stars" disabled><option value="0">0 星</option><option value="1">★</option><option value="2">★★</option><option value="3">★★★</option></select>' : `<input name="${k}" placeholder="${k === "category" ? "留空可清除分类" : "填写新的" + labels[k]}" disabled>`}</label>`).join("")}<div class="modal-actions"><button type="button" id="cancelBatch" class="button">取消</button><button class="button primary">应用修改</button></div></form>`,
  );
  action("cancelBatch", closeModal);
  $("batchForm")
    .querySelectorAll("[data-enable]")
    .forEach(
      (el) =>
        (el.onchange = () =>
          ($("batchForm").elements[el.dataset.enable].disabled = !el.checked)),
    );
  $("batchForm").onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      const values = Object.fromEntries(new FormData(e.target));
      if (!Object.keys(values).length)
        throw Error("请勾选至少一个需要修改的字段");
      if ("product" in values && !values.product.trim())
        throw Error("产品名称不能为空");
      await api.batch(ids(), values);
      closeModal();
      await load();
      toast("批量修改已保存");
    });
  };
});
function updateDocCount() {
  for (const id of ["count", "metricDoc", "docTotal"])
    $(id).textContent = state.docRows.length;
}
function renderPreview() {
  updateDocCount();
  $("docProducts").textContent = state.docRows.length
    ? unique(state.docRows.map((r) => r.product)).join(" / ")
    : "从参数库勾选条目，加入本次文档。";
  $("backToLibrary").hidden = !state.docRows.length;
  $("saveTask").disabled = !state.docRows.length;
  $("word").disabled = !state.docRows.length;
  $("previewRows").innerHTML = state.docRows.length
    ? state.docRows
        .map(
          (r, i) =>
            `<article class="previewCard"><div class="preview-heading"><span class="index-badge">${String(i + 1).padStart(2, "0")}</span><strong>${esc(r.product)} ${r.category ? `<span class="muted">/ ${esc(r.category)}</span>` : ""}</strong><button class="icon-button" data-up="${i}" title="上移" ${i === 0 ? "disabled" : ""}>↑</button><button class="icon-button" data-down="${i}" title="下移" ${i === state.docRows.length - 1 ? "disabled" : ""}>↓</button><button class="icon-button" data-del="${i}" title="移出本次文档">×</button></div><label class="field">参数内容<textarea data-content="${i}">${esc(r.content)}</textarea></label><label class="field">参数要求<textarea data-requirement="${i}">${esc(r.requirement)}</textarea></label></article>`,
        )
        .join("")
    : '<div class="panel empty-state"><div class="empty-symbol">▧</div><h3>先选参数，再生成文档</h3><p>到参数库勾选需要的条目，点击“加入文档清单”。<br>回到这里调整顺序、编辑内容并导出 Word。</p><button id="emptyDocAdd" class="button primary">从参数库添加 →</button></div>';
  if ($("emptyDocAdd")) action("emptyDocAdd", pickDocumentParameters);
  for (const key of ["content", "requirement"])
    $("previewRows")
      .querySelectorAll(`[data-${key}]`)
      .forEach(
        (el) =>
          (el.oninput = () => {
            state.docRows[Number(el.dataset[key])][key] = el.value;
            state.docDirty = true;
          }),
      );
  for (const kind of ["up", "down", "del"])
    $("previewRows")
      .querySelectorAll(`[data-${kind}]`)
      .forEach(
        (b) =>
          (b.onclick = () => {
            const i = Number(b.dataset[kind]);
            if (kind === "del") state.docRows.splice(i, 1);
            else {
              const j = i + (kind === "up" ? -1 : 1);
              [state.docRows[i], state.docRows[j]] = [
                state.docRows[j],
                state.docRows[i],
              ];
            }
            state.docDirty = true;
            renderPreview();
          }),
      );
}
function addToDocument() {
  const chosen = new Set(ids());
  let n = 0;
  for (const r of state.all.filter((r) => chosen.has(r.id) && !r.deleted))
    if (!state.docRows.some((x) => x.id === r.id)) {
      state.docRows.push(structuredClone(r));
      n++;
    }
  if (n) state.docDirty = true;
  state.selected.clear();
  renderRows();
  updateDocCount();
  toast(
    n
      ? `已加入 ${n} 条参数，可前往文档工作台继续编辑`
      : "所选参数已在文档清单中",
  );
}
action("addToDoc", async () => {
  const returnToDocument = documentPicking;
  addToDocument();
  if (returnToDocument && await navigate("preview"))
    document.querySelector("main").scrollTop = documentScroll;
});
let wordLayouts = [];
async function loadWordLayouts(select) {
  const {list, defaultId} = await api.wordLayouts();
  wordLayouts = list;
  const control = $("custom");
  const current = select || control.value;
  control.querySelectorAll('[data-layout]').forEach(option=>option.remove());
  for (const item of list) {
    const option = new Option(item.name, "layout:"+item.id);
    option.dataset.layout = "true";
    control.add(option);
  }
  control.value = select || (defaultId ? "layout:"+defaultId : current);
  if (control.selectedIndex < 0) control.value = "default";
}
action("manageWordLayout", async () => {
  await loadWordLayouts($("custom").value);
  const selected = $("custom").value.slice(7);
  const current = wordLayouts.find(item => item.id === selected && item.kind === tenderLayout.defaults.kind);
  const config = tenderLayout.settings(current);
  if (!(await navigate("wordDesigner"))) return;
  state.wordLayoutDirty = false;
  $("wordDesignerView").classList.remove("show-word-preview");
  const number = (key, label, step) => {
    const [min, max] = tenderLayout.ranges[key];
    return `<label>${label}<input name="${key}" type="number" min="${min}" max="${max}" step="${step}" value="${config[key]}" required></label>`;
  };
  const font = (key, label) => `<label>${label}<select name="${key}">${tenderLayout.fonts.map(name =>
    `<option ${name === config[key] ? "selected" : ""}>${name}</option>`).join("")}</select></label>`;
  $("wordDesignerView").innerHTML = `<div class="word-designer">
    <form id="wordLayoutForm">
      <div class="word-designer-options">
        <h2>模板</h2><label>名称<input name="title" required value="${esc(current?.name || "招标参数模板")}" maxlength="100"></label>
        <h2>标题与正文</h2>
        ${font("headingFont", "标题字体")}${font("bodyFont", "条款字体")}
        ${number("titleSize", "文档标题（磅）", ".5")}${number("productSize", "产品标题（磅）", ".5")}
        ${number("bodySize", "条款字号（磅）", ".5")}${number("lineSpacing", "正文行距（倍）", ".1")}
        <h2>A4 页边距</h2>
        ${number("verticalMargin", "上下（厘米）", ".1")}${number("horizontalMargin", "左右（厘米）", ".1")}
        <label><input type="checkbox" name="includeRequirements" ${config.includeRequirements ? "checked" : ""}>输出参数要求</label>
      </div>
      <footer class="word-designer-actions"><button type="button" id="cancelWordLayout" class="button">返回文档工作台</button>
      <label><input type="checkbox" name="defaultTemplate">设为默认</label>
      <button class="button primary" value="save">保存模板</button>${current ? '<button class="button" value="copy">另存为</button>' : ""}</footer>
    </form>
    <aside class="word-preview-pane" aria-label="版式预览">
      <div class="word-preview-title"><h2>版式预览</h2><button type="button" id="wordPreviewToggle" class="button small">预览</button></div>
      <div id="wordLayoutPreview"></div>
    </aside>
  </div>`;
  const form = $("wordLayoutForm");
  const draft = () => tenderLayout.settings({
    kind: config.kind, headingFont: form.elements.headingFont.value, bodyFont: form.elements.bodyFont.value,
    ...Object.fromEntries(Object.keys(tenderLayout.ranges).map(key => [key, form.elements[key].valueAsNumber])),
    includeRequirements: form.elements.includeRequirements.checked,
  });
  const preview = () => {
    const values = draft();
    const rows = state.docRows.length ? state.docRows.slice(0, 8) : [
      { product: "下一代防火墙", content: "支持按用户、应用和服务配置访问控制策略。", requirement: "提供功能截图。" },
      { product: "下一代防火墙", content: "支持查询策略命中日志，并按照时间范围导出。" },
      { product: "日志审计平台", content: "支持归档日志检索和审计结果导出。" },
      { product: "日志审计平台", content: "支持按角色限制审计结果的查看范围。", requirement: "提供检测报告。" },
    ];
    const display = $("wordLayoutPreview");
    display.innerHTML = `<section class="word-paper tender-paper" aria-label="A4 版式示意">
      <h3>${esc($("title").value || "招标参数")}</h3>
      ${tenderLayout.productGroups(rows).map((group, index) => `<section class="tender-product">
        <h4>${index+1}. ${esc(group.product)}</h4>
        ${group.rows.map((row, i) => `<div class="tender-clause"><span>${i+1}.</span><p>${esc(row.content)}</p></div>
          ${values.includeRequirements && row.requirement?.trim() ? `<p class="tender-requirement">${esc(row.requirement)}</p>` : ""}`).join("")}
      </section>`).join("")}
      <footer>1</footer>
    </section>`;
    const paper = display.firstElementChild;
    for (const [key, value] of Object.entries({
      "page-horizontal": values.horizontalMargin / 21 * 100 + "%",
      "page-vertical": values.verticalMargin / 21 * 100 + "%",
      "page-heading": values.headingFont, "page-font": values.bodyFont, "page-size": values.bodySize,
      "title-size": values.titleSize, "product-size": values.productSize, "line-spacing": values.lineSpacing,
    })) paper.style.setProperty("--" + key, String(value));
  };
  action("cancelWordLayout", () => navigate("preview"));
  action("wordPreviewToggle", () => {
    const active = $("wordDesignerView").classList.toggle("show-word-preview");
    $("wordPreviewToggle").textContent = active ? "返回设置" : "预览";
  });
  form.oninput = () => { state.wordLayoutDirty = true; preview(); };
  form.onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const id = await api.saveWordLayout({
        ...draft(), id: event.submitter?.value === "copy" ? undefined : current?.id,
        name: form.elements.title.value,
      }, form.elements.defaultTemplate.checked);
      await loadWordLayouts("layout:" + id);
      state.docDirty = true;
      state.wordLayoutDirty = false;
      await navigate("preview");
    });
  };
  preview();
});
function task() {
  if (!state.docRows.length) throw Error("请先从参数库添加条目");
  if (!$("title").value.trim()) throw Error("请填写文档名称");
  if (state.docRows.some((r) => !r.content.trim()))
    throw Error("文档中存在内容为空的参数，请补充或移除");
  return {
    id: state.taskId,
    title: $("title").value.trim(),
    rows: state.docRows,
    custom: $("custom").value === "custom",
    layoutId: $("custom").value.startsWith("layout:") ? $("custom").value.slice(7) : "",
  };
}
async function tasks() {
  const data = await api.tasks();
  $("taskList").innerHTML = data.length
    ? data
        .map(
          (t, i) =>
            `<button class="task-item ${t.id === state.taskId ? "active" : ""}" data-task="${i}">${esc(t.title)}<small>${t.rows.length} 条参数 · 点击继续编辑</small></button>`,
        )
        .join("")
    : '<p class="muted">保存任务后，可在这里继续编辑。</p>';
  $("taskList")
    .querySelectorAll("[data-task]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(async () => {
            if (
              state.docDirty &&
              !(await ask(
                "打开已保存任务？",
                "当前文档有未保存的修改，打开其他任务将丢弃这些修改。",
                "打开任务",
              ))
            )
              return;
            const t = data[Number(b.dataset.task)];
            state.taskId = t.id;
            state.docRows = structuredClone(t.rows);
            $("title").value = t.title;
            $("custom").value = t.layoutId ? "layout:"+t.layoutId : t.custom ? "custom" : "default";
            state.docDirty = false;
            renderPreview();
            await tasks();
          })),
    );
}
action("refreshTasks", tasks);
$("title").oninput = () => (state.docDirty = true);
$("custom").onchange = () => (state.docDirty = true);
action("saveTask", () =>
  busy($("saveTask"), "保存中…", async () => {
    state.taskId = (await api.saveTask(task())).id;
    state.docDirty = false;
    await tasks();
    toast("任务已保存，可稍后继续编辑");
  }),
);
action("word", () =>
  busy($("word"), "正在生成…", async () => {
    if (await api.word(task())) toast("Word 文档已导出");
  }),
);
action("newTask", async () => {
  if (
    state.docRows.length &&
    !(await ask(
      "新建空白任务？",
      "当前文档清单将清空。已保存的任务仍可重新打开。",
      "新建任务",
    ))
  )
    return;
  state.docRows = [];
  state.taskId = null;
  state.docDirty = false;
  $("title").value = "招标技术参数";
  $("custom").value = "default";
  renderPreview();
  await tasks();
});
action("wordTemplateSample", async () => {
  if (await api.wordTemplateSample()) toast("Word 模板示例已保存");
});
action("template", () => {
  modal(
    "使用自己的 Word 模板",
    '<p>请使用已设置占位字段的 .docx 模板。选择后将用于“我的 Word 模板”输出。</p><p>文档标题：{title}<br>重复条目：{#rows} … {/rows}<br>条目字段：{no}、{product}、{content}、{requirement}</p><div class="modal-actions"><button id="chooseTemplate" class="button primary">选择模板文件</button></div>',
  );
  action("chooseTemplate", async () => {
    if (await api.template()) {
      $("custom").value = "custom";
      state.docDirty = true;
      closeModal();
      toast("模板已设置");
    }
  });
});
function validImport(r) {
  return !!String(r.product || "").trim() && !!String(r.content || "").trim();
}
function validateImport() {
  const missing = state.importRows.filter((r) => !validImport(r)).length;
  const known = new Set(state.all.filter(row => !row.deleted).map(importKey));
  let duplicate = 0;
  for (const row of state.importRows.filter(validImport)) {
    const key = importKey(row);
    if (known.has(key)) duplicate++;
    known.add(key);
  }
  $("importSummary").textContent = `可入库 ${state.importRows.length - missing - duplicate} 条 · 待确认 ${missing} 条 · 重复 ${duplicate} 条`;
  $("importValidation").textContent = missing
    ? `${missing} 条缺少产品名称或参数内容，请补充后入库。`
    : state.importRows.length
      ? "所有条目已通过必填检查，可确认入库。"
      : "没有可导入的条目，请重新选择文件。";
  $("confirmImport").disabled = missing > 0 || !state.importRows.length;
  $("confirmImport").textContent = `确认入库（${state.importRows.length} 条）`;
  $("imports")
    .querySelectorAll("[data-import-index]")
    .forEach((el) => {
      const i = Number(el.dataset.importIndex);
      el.classList.toggle("invalid", !validImport(state.importRows[i]));
      el.querySelector(".invalid-note").textContent = validImport(
        state.importRows[i],
      )
        ? ""
        : "待补充：产品名称和参数内容为必填项";
    });
}
function renderImport() {
  const data = state.importRows;
  $("importStart").hidden = true;
  $("importReview").hidden = false;
  $("reviewStep").classList.add("active");
  $("imports").innerHTML = data
    .map(
      (r, i) =>
        `<div class="import-item" data-import-index="${i}"><label class="item-num"><input type="checkbox" data-select-import="${i}" aria-label="选择候选条目 ${i + 1}" ${r.selected ? "checked" : ""}>${i + 1}</label><div><div class="import-fields"><input data-key="line" aria-label="产品线" placeholder="产品线" value="${esc(r.line)}"><input data-key="product" aria-label="产品名称" placeholder="产品名称 *" value="${esc(r.product)}"><input data-key="category" aria-label="功能分类" placeholder="功能分类（可空）" value="${esc(r.category)}"><select data-key="stars" aria-label="推荐指数">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${Number(r.stars ?? 1) === n ? "selected" : ""}>${"★".repeat(n)}</option>`).join("")}</select><button class="icon-button" data-remove-row="${i}" title="移除候选条目">×</button></div><div class="import-content"><label class="field">参数内容 *<textarea data-key="content">${esc(r.content)}</textarea></label><label class="field">参数要求<textarea data-key="requirement">${esc(r.requirement)}</textarea></label></div>${r.source ? `<small>来源 ${esc(r.source)}</small>` : ""}${r.proofHint ? `<p class="muted">待关联本地材料 · ${esc(r.proofHint)}</p>` : ""}<div class="invalid-note"></div></div></div>`,
    )
    .join("");
  $("imports")
    .querySelectorAll("[data-key]")
    .forEach(
      (el) =>
        (el.oninput = () => {
          state.importRows[
            Number(el.closest("[data-import-index]").dataset.importIndex)
          ][el.dataset.key] = el.value;
          validateImport();
        }),
    );
  $("imports")
    .querySelectorAll("[data-remove-row]")
    .forEach(
      (b) =>
        (b.onclick = () => {
          state.importRows.splice(Number(b.dataset.removeRow), 1);
          renderImport();
        }),
    );
  const refreshSelection = () => {
    const count = data.filter(row => row.selected).length;
    $("applySelected").disabled = !count;
    $("applySelected").textContent = `应用到所选（${count}）`;
  };
  for (const input of $("imports").querySelectorAll("[data-select-import]")) {
    input.onchange = () => {
      data[Number(input.dataset.selectImport)].selected = input.checked;
      refreshSelection();
    };
  }
  refreshSelection();
  validateImport();
}
async function chooseImport() {
  if (
    state.importRows.length &&
    !(await ask("重新选择资料？", "当前尚未入库的候选条目将被替换。", "继续"))
  )
    return;
  await busy($("chooseImport"), "正在本地识别…", async () => {
    const result = await api.parse();
    if (result === null) return;
    if (!result.length)
      throw Error("未识别到条目，请检查文件是否包含表格或文字。");
    state.importRows = result.map((r) => ({
      ...r,
      stars: r.stars === "" ? 1 : Number(r.stars ?? 1),
    }));
    renderImport();
    toast(`识别到 ${result.length} 条，请检查产品归属与条款内容`);
  });
}
action("manageExcelFormat", async () => {
  const sheets = await api.inspectExcel();
  if (!sheets?.length) return;
  const saved = await api.excelFormats();
  const labels = {line:"产品线",product:"产品",category:"功能分类",level:"参数级别",content:"参数内容",
    requirement:"参数要求",stars:"推荐指数",notes:"内部备注",proof:"证明材料文件名"};
  modal("Excel 导入格式配置", `<form id="excelFormatForm">
    <label>已有格式 <select name="preset"><option value="">新建格式</option>${saved.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}</option>`).join("")}</select></label>
    <label>名称 <input name="title" required></label>
    <label>来源工作表 <select name="sheet">${sheets.map(sheet=>`<option>${esc(sheet.name)}</option>`).join("")}</select></label>
    <label>表头行 <input name="header" type="number" min="1" max="100" value="1" required></label>
    <div id="excelMapping"></div><div id="excelSample"></div><p id="excelFormatError" role="status"></p>
    <button class="button" value="save">保存格式</button><button class="button" value="export">另存 Excel 格式文件</button>
    <button class="button primary" value="apply">使用此格式导入</button></form>`);
  const form = $("excelFormatForm");
  const controls = form.elements;
  const sheet = () => sheets.find(item=>item.name===controls.sheet.value);
  const headers = () => sheet().rows[Number(controls.header.value)-1] || [];
  let id;
  function render(mapping = {}) {
    $("excelMapping").innerHTML = headers().map((header,index)=>header ? `<label class="field">${esc(header)}
      <select data-column="${index}"><option value="">跳过</option>${Object.entries(labels).map(([key,title])=>
        `<option value="${key}" ${mapping[index]===key?"selected":""}>${title}</option>`).join("")}</select></label>` : "").join("");
    preview();
  }
  function snapshot() {
    const mapping = Object.fromEntries([...form.querySelectorAll("[data-column]")].filter(el=>el.value).map(el=>[el.dataset.column,el.value]));
    return {id,name:controls.title.value,sheet:controls.sheet.value,headerRow:Number(controls.header.value),headers:headers(),mapping};
  }
  function preview() {
    const state = snapshot();
    const entries=Object.entries(state.mapping);
    const keys=entries.map(([,key])=>key);
    $("excelFormatError").textContent = new Set(keys).size!==keys.length ? "同一字段只能对应一列"
      : !keys.includes("product") || !keys.includes("content") ? "请选择产品和参数内容对应的列" : "";
    $("excelSample").innerHTML = `<table><thead><tr>${keys.map(key=>`<th>${labels[key]}</th>`).join("")}</tr></thead><tbody>
      ${sheet().rows.slice(state.headerRow,state.headerRow+4).map(row=>`<tr>${entries.map(([index])=>`<td>${esc(row[index])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }
  controls.preset.onchange = () => {
    const item=saved.find(value=>value.id===controls.preset.value);
    id=item?.id;
    controls.title.value=item?.name || "";
    if (item && sheets.some(sheet=>sheet.name===item.sheet)) controls.sheet.value=item.sheet;
    controls.header.value=item?.headerRow || 1;
    const current=headers();
    render(item ? Object.fromEntries(Object.entries(item.mapping).flatMap(([index,key])=>{
      const match=current.indexOf(item.headers[index]); return match<0?[]:[[match,key]];
    })) : {});
  };
  controls.sheet.onchange = () => render();
  controls.header.oninput = () => render();
  form.onchange = preview;
  form.onsubmit = event => {
    event.preventDefault();
    if ($("excelFormatError").textContent) return;
    run(async ()=>{
      const format=snapshot();
      if (event.submitter.value==="save") {
        const entry=await api.saveExcelFormat(format);
        id=entry.id;
        toast("导入格式已保存");
      } else if (event.submitter.value==="export") await api.exportExcelFormat(format);
      else {
        const rows=await api.useExcelFormat(format);
        if (!rows.length) throw Error("表头下没有参数");
        state.importRows=rows.map(row=>({...row,stars:row.stars === "" ? 1 : Number(row.stars ?? 1)}));
        closeModal();
        renderImport();
      }
    });
  };
  render();
});
action("downloadImportTemplate", async () => {
  if (await api.importTemplate()) toast("Excel 导入模板已保存");
});
action("chooseImport", chooseImport);
action("cancelImport", chooseImport);
function applyImportDefaults(selectedOnly) {
  const values = {
    line: $("defaultLine").value.trim(),
    product: $("defaultProduct").value.trim(),
    category: $("defaultCategory").value.trim(),
    level: $("defaultLevel").value.trim(),
  };
  if (!Object.values(values).some(Boolean))
    throw Error("请先填写需要统一设置的归属信息");
  state.importRows.filter(row => !selectedOnly || row.selected).forEach((r) => {
    for (const [k, v] of Object.entries(values)) if (v) r[k] = v;
  });
  renderImport();
  toast(selectedOnly ? "已应用到所选候选条目" : "已应用到全部候选条目");
}
action("applyDefaults", () => applyImportDefaults(false));
action("applySelected", () => applyImportDefaults(true));
function importKey(row) {
  return JSON.stringify(["line", "product", "category", "content"].map(key => String(row[key] ?? "").trim()));
}
action("confirmImport", () =>
  busy($("confirmImport"), "正在入库…", async () => {
    if (state.importRows.some((r) => !validImport(r)))
      throw Error("请补齐必填项");
    const keys = new Set(state.all.filter(row => !row.deleted).map(importKey));
    const fresh = state.importRows.filter(row => {
      const key = importKey(row);
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    });
    const duplicates = state.importRows.length - fresh.length;
    if (duplicates && !(await ask("发现重复条目", `发现 ${duplicates} 条归属与正文相同的条目。是否跳过重复项，导入其余 ${fresh.length} 条？`, "跳过重复项"))) return;
    const n = fresh.length ? await api.importRows(fresh) : 0;
    state.importRows = [];
    $("importReview").hidden = true;
    $("importStart").hidden = false;
    $("doneStep").classList.add("active");
    $("reviewStep").classList.remove("active");
    await load();
    await navigate("library");
    toast(`已导入 ${n} 条参数`);
  }),
);
function exportScope() {
  return state.selected.size
    ? [...state.selected]
    : state.rows.map((r) => r.id);
}
function share(ids, label) {
  if (!ids.length) throw Error("当前范围没有可分享的参数");
  modal(
    "分享参数库",
    `<p>${esc(label)}，共 ${ids.length} 条参数。</p><label class="option-row"><input id="shareFiles" type="checkbox" checked>包含证明材料</label><label class="option-row"><input id="shareNotes" type="checkbox">包含内部备注</label><label class="option-row"><input id="shareStars" type="checkbox" checked>包含推荐指数</label><div class="modal-actions"><button id="confirmExport" class="button primary">导出 .ebid 资料包</button></div>`,
  );
  action("confirmExport", () =>
    busy($("confirmExport"), "正在打包…", async () => {
      if (
        await api.export(ids, {
          attachments: $("shareFiles").checked,
          notes: $("shareNotes").checked,
          stars: $("shareStars").checked,
        })
      ) {
        closeModal();
        toast("资料包已保存");
      }
    }),
  );
}
action("export", () =>
  share(
    exportScope(),
    state.selected.size ? "分享勾选条目" : "分享当前筛选结果",
  ),
);
action("shareAll", () =>
  share(
    state.all.filter((r) => !r.deleted).map((r) => r.id),
    "分享全部有效参数",
  ),
);
action("excel", async () => {
  const scope = exportScope();
  if (!scope.length) throw Error("没有可导出的条目");
  if (await api.excel(scope)) toast("Excel 已导出");
});
action("backup", () =>
  busy($("backup"), "正在备份…", async () => {
    if (await api.backup()) toast("完整备份已保存");
  }),
);
action("restoreBackup", async () => {
  if (
    !(await ask(
      "从完整备份恢复？",
      "将替换当前参数库、附件关联、生成任务与模板。恢复前自动备份当前资料。",
      "选择备份文件",
    ))
  )
    return;
  if (await api.restoreBackup()) {
    state.selected.clear();
    state.docRows = [];
    state.taskId = null;
    state.docDirty = false;
    await load();
    updateDocCount();
    toast("完整备份已恢复");
  }
});
action("merge", async () => {
  const summary = await api.inspectPackage();
  if (!summary) return;
  modal(
    "导入资料包",
    `<p>包含 ${summary.total} 条参数，其中 ${summary.existing} 条编号与本地相同。导入前会自动备份。</p><p>仅新增：保留本地已有版本。<br>采用导入版本：替换相同编号的本地条目。</p><div class="modal-actions"><button id="mergeNew" class="button primary">仅新增</button><button id="mergeReplace" class="button">采用导入版本</button></div>`,
  );
  for (const [id, mode] of [
    ["mergeNew", "new"],
    ["mergeReplace", "replace"],
  ])
    action(id, async () => {
      if (
        mode === "replace" &&
        summary.existing &&
        !(await ask(
          "替换本地版本？",
          `将替换 ${summary.existing} 条已有参数，导入前会自动备份。`,
          "确认替换",
        ))
      )
        return;
      await api.mergePackage(mode);
      closeModal();
      await load();
      toast("资料包已导入");
    });
});
action("update", () =>
  busy($("update"), "正在检查…", async () => {
    const result = await api.checkUpdate();
    if (!result.available) {
      $("updateStatus").textContent = "当前已是最新版本";
      return toast("当前已是最新版本");
    }
    if (
      await ask(
        "发现新版本",
        `版本 ${result.version} 可用。是否下载更新？`,
        "下载更新",
      )
    ) {
      await api.downloadUpdate();
      if (
        await ask(
          "更新已下载",
          "请先保存正在编辑的内容，然后重启安装。",
          "重启安装",
        )
      )
        await api.installUpdate();
    }
  }),
);
document.addEventListener("keydown", (e) => {
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "k" &&
    $("modal").open === false &&
    $("detail").hidden
  ) {
    e.preventDefault();
    run(async () => {
      await navigate("library");
      $("search").focus();
    });
  }
  if (e.key === "Escape" && !$("detail").hidden && !$("modal").open) {
    e.preventDefault();
    run(closeEditor);
  }
});
window.addEventListener("beforeunload", (e) => {
  if (state.drawerDirty || state.docDirty || state.wordLayoutDirty || state.importRows.length) {
    e.preventDefault();
    e.returnValue = "";
    run(async () => {
      if (
        await ask(
          "退出 EazyBidding？",
          "存在未保存的编辑、文档或导入候选内容，退出将丢失这些修改。",
          "放弃并退出",
        )
      ) {
        state.drawerDirty = false;
        state.docDirty = false;
        state.importRows = [];
        window.close();
      }
    });
  }
});
$("findProduct").oninput = catalog;
action("generate", async () => {
  addToDocument();
  await navigate("preview");
});
let directory = null;
let directoryEdit = null;
const directoryLabels = { line: "产品线", product: "产品", category: "分类", level: "级别" };
function leaveDirectoryEdit() {
  if (directoryEdit?.value !== undefined && directoryEdit.value !== (directoryEdit.old || "") &&
      !window.confirm("放弃尚未保存的修改？")) return false;
  directoryEdit = null;
  return true;
}
async function manageDirectory(levels = false) {
  const returnScroll = document.querySelector("main").scrollTop;
  if (!(await navigate("directory"))) return;
  directory = { levels, returnScroll, line: $("line").value || ($("product").value ? "" : null), product: $("product").value,
    category: $("category").value, depth: $("product").value ? 2 : $("line").value ? 1 : 0 };
  renderDirectory();
}
function renderDirectory() {
  const host = $("directoryView");
  const offsets = directory.offsets ||= {};
  const scrollKey = list => JSON.stringify([list.dataset.field, list.dataset.parent]);
  host.querySelectorAll(".directory-list").forEach(list => {
    if (list.getClientRects().length) offsets[scrollKey(list)] = list.scrollTop;
  });
  const source = [...catalogEntries, ...state.all];
  const { levels, line, product, depth } = directory;
  const fields = levels ? ["level"] : ["line", "product", "category"];
  const operations = [];
  function command(label, action, primary = false) {
    operations.push(action);
    return `<button class="button small ${primary ? "primary" : ""}" data-command="${operations.length - 1}">${esc(label)}</button>`;
  }
  function go(action) {
    if (!leaveDirectoryEdit()) return;
    action();
    if (!directoryEdit) renderDirectory();
  }
  function scope(field) {
    return field === "product" ? { line } : field === "category" ? { line, product } : {};
  }
  function input(field, mode, old) {
    directoryEdit = { field, mode, old, value: old || "" };
    renderDirectory();
    const control = $("directoryInput");
    control?.scrollIntoView({ block: "nearest" });
    control?.focus();
    control?.select();
  }
  function scoped(row, field) {
    return Object.entries(scope(field)).every(([key, value]) => row[key] === value);
  }
  function batchRows(field, value) {
    const existing = new Set(source.filter(row => scoped(row, field)).map(row => row[field]));
    const seen = new Set();
    return value.split(/\r?\n/).map(name => name.trim()).filter(Boolean).map(name => {
      const status = seen.has(name) ? "粘贴中重复" : existing.has(name) ? "当前范围已有" : "将新增";
      seen.add(name);
      return { name, status };
    });
  }
  async function save(field, names, old, migration) {
    await api.editCatalog({ field, ...scope(field), names, old, migration });
    directoryEdit = null;
    if (names.length) directory[field] = names[0];
    else if (directory[field] === old) directory[field] = field === "line" ? null : "";
    if (field === "line" || field === "product") {
      if (!old || !names.length) directory.category = "";
      if (field === "line" && (!old || !names.length)) directory.product = "";
    }
    const selected = field !== "level" && old && $("line").value === (field === "line" ? old : line) &&
      (field === "line" || $("product").value === (field === "product" ? old : product));
    const filters = ["line", "product", "category"].map(key => $(key).value);
    if (selected && (field !== "category" || filters[2] === old)) {
      const index = fields.indexOf(field);
      filters[index] = names[0] || "";
      if (!names.length) filters.fill("", index + 1);
    }
    const levelFilter = $("level").value === old && field === "level" ? names[0] || "" : $("level").value;
    await load();
    ["line", "product", "category", "level"].forEach((key, index) => {
      $(key).value = [...$(key).options].some(option => option.value === [...filters, levelFilter][index])
        ? [...filters, levelFilter][index] : "";
      if (index < 3) catalog();
    });
    renderDirectory();
    const column = host.querySelectorAll(".directory-column")[fields.indexOf(field)];
    column?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }
  const edit = directoryEdit;
  function editor(field) {
    return `<form id="directoryForm" class="directory-edit"><input id="directoryInput" aria-label="${directoryLabels[field]}名称" value="${esc(edit.value)}" required>
      <button class="button small primary">保存</button><button type="button" id="directoryCancel" class="button small">取消</button>
      <span id="directoryError" role="status"></span></form>`;
  }
  const toolbar = `<div class="directory-toolbar">${command("返回参数库", async () => {
      if (await navigate("library")) document.querySelector("main").scrollTop = directory.returnScroll || 0;
    })}<div class="spacer"></div>
    ${command("产品目录", () => go(() => { directory.levels = false; directory.references = ""; }), !levels)}
    ${command("参数级别", () => go(() => { directory.levels = true; directory.references = ""; }), levels)}</div>`;
  if (edit?.mode === "batch") {
    host.innerHTML = toolbar + `<div class="directory-batch"><h2>批量添加${directoryLabels[edit.field]}</h2>
      <p>目标 · ${esc(Object.values(scope(edit.field)).join(" › ") || (levels ? "全库参数级别" : "产品目录"))}</p>
      <form id="directoryForm"><textarea id="directoryInput" aria-label="粘贴 Excel 一列" placeholder="粘贴 Excel 一列">${esc(edit.value)}</textarea>
      <div id="directoryPreview" class="directory-preview"></div><button id="directorySubmit" class="button primary"></button>
      <button type="button" id="directoryCancel" class="button">取消</button></form></div>`;
  } else if (directory.references) {
    host.innerHTML = toolbar + `<div class="directory-batch"><h2>${esc(directory.references)} · 引用参数</h2>
      ${command("返回参数级别", () => { directory.references = ""; renderDirectory(); })}
      <ul>${state.all.filter(row => row.level === directory.references).map(row => `<li>${esc([row.line, row.product, row.category].filter(Boolean).join(" › "))} · ${esc(row.content)}${row.deleted ? "（回收站）" : ""}</li>`).join("")}</ul></div>`;
  } else {
    const path = levels ? "" : `<div class="directory-path">${command("产品线", () => go(() => { directory.depth = 0; }))}
      ${line !== null ? command(line || "未分产品线", () => go(() => { directory.depth = 1; })) : ""}
      ${product ? command(product, () => go(() => { directory.depth = 2; })) : ""}</div>`;
    host.innerHTML = toolbar + path + `<div class="directory-columns ${levels ? "levels" : ""}">${fields.map((field, index) => {
      const label = directoryLabels[field];
      const ready = field !== "product" && field !== "category" || (field === "product" ? line !== null : product);
      const title = ({ product: line ? line + "下的产品" : "产品", category: product ? product + "的功能分类" : "功能分类" })[field] || (levels ? "级别名称" : label);
      const names = unique(source.filter(row => scoped(row, field)).map(row => row[field]));
      if (field === "line" && source.some(row => row.product && row.line === "")) names.push("");
      const selected = directory[field];
      const editing = edit?.field === field && edit.mode === "single";
      const items = ready ? names.map(name => {
        if (editing && edit.old === name) return editor(field);
        const count = state.all.filter(row => scoped(row, field) && row[field] === name && (levels || !row.deleted)).length;
        return `<div class="directory-row">${command(name || "未分产品线", () => go(() => {
          if (directory[field] !== name) {
            directory[field] = name;
            if (index === 0 && !levels) directory.product = "";
            if (index < 2 && !levels) directory.category = "";
          }
          directory.depth = Math.min(index + 1, 2);
        })).replace('class="button small "', `class="directory-item" aria-pressed="${selected === name}" title="${esc(name)}"`)}
        ${levels ? command(count + " 条", () => go(() => { directory.references = name; })) : field === "category" ? `<small>${count} 条参数</small>` : ""}</div>`;
      }).join("") : "";
      return `<section class="directory-column ${index === depth || levels ? "current-depth" : ""}">
        <h2>${esc(title)}${levels ? '<small>使用该级别的参数</small>' : ""}</h2><div class="directory-commands">${ready ? command((levels ? "新增" : "新建") + label, () => go(() => input(field, "single"))) +
          command("批量添加", () => go(() => input(field, "batch"))) : ""}
          ${selected && names.includes(selected) ? command("改名", () => go(() => input(field, "single", selected))) +
          command("删除", () => go(() => input(field, "remove", selected))) : ""}</div>
        <div class="directory-list" data-field="${field}" data-parent="${esc(JSON.stringify(scope(field)))}">${items || (editing && !edit.old ? "" : `<p class="muted">${!ready ? "请先选择上一级" : field === "category" ? "此产品尚未设置功能分类" : "暂无" + label}</p>`)}
        ${editing && !edit.old ? editor(field) : ""}</div></section>`;
    }).join("")}</div>`;
  }
  if (edit?.mode === "remove") {
    const { field, old } = edit;
    const matches = row => scoped(row, field) && row[field] === old;
    const count = state.all.filter(matches).length;
    const children = new Set(source.filter(matches).flatMap(row => field === "line"
      ? [row.product && JSON.stringify([row.product]), row.category && JSON.stringify([row.product, row.category])]
      : field === "product" ? [row.category] : []).filter(Boolean)).size;
    const blocked = field !== "level" && (count || children);
    host.insertAdjacentHTML("beforeend", `<form id="directoryForm" class="directory-delete"><strong>删除「${esc([...Object.values(scope(field)), old].join(" › "))}」</strong>
      <p>${count} 条关联参数（含回收站），${children} 个下级目录。${blocked ? "请先迁移参数或移除下级目录。" : field === "level" ? "参数和附件将保留。" : ""}</p>
      ${field === "level" && count ? `<label>迁移至 <select id="directoryMigration"><option value="">未指定</option>${unique(source.map(row => row.level)).filter(name => name !== old).map(name => `<option>${esc(name)}</option>`).join("")}</select></label>` : ""}
      <button class="button" ${blocked ? "disabled" : ""}>确认删除</button><button type="button" id="directoryCancel" class="button">取消</button></form>`);
  }
  host.querySelectorAll(".directory-list").forEach(list => { list.scrollTop = offsets[scrollKey(list)] || 0; });
  host.onclick = event => {
    const button = event.target.closest("[data-command]");
    if (!button) return;
    try { Promise.resolve(operations[Number(button.dataset.command)]()).catch(error => toast(error.message, true)); }
    catch (error) { toast(error.message, true); }
  };
  if (!edit) return;
  const form = $("directoryForm");
  const control = $("directoryInput");
  $("directoryCancel").onclick = () => { directoryEdit = null; renderDirectory(); };
  form.onkeydown = event => {
    if (event.key === "Escape") { event.preventDefault(); $("directoryCancel").click(); }
    if (event.key === "Enter" && event.isComposing) event.preventDefault();
  };
  function update() {
    edit.value = control.value;
    if (edit.mode !== "batch") return;
    const rows = batchRows(edit.field, edit.value);
    const total = rows.filter(row => row.status === "将新增").length;
    $("directoryPreview").innerHTML = `<table><thead><tr><th>名称</th><th>处理结果</th></tr></thead><tbody>${rows.map(row => `<tr><td>${esc(row.name)}</td><td>${row.status}</td></tr>`).join("")}</tbody></table>`;
    $("directorySubmit").textContent = `添加 ${total} 个${directoryLabels[edit.field]}`;
    $("directorySubmit").disabled = !total;
  }
  if (control) { control.oninput = update; update(); }
  form.onsubmit = event => {
    event.preventDefault();
    const { field, value, old, mode } = edit;
    if (mode === "single") {
      const name = value.trim();
      if (!name || name !== old && batchRows(field, name)[0]?.status === "当前范围已有") {
        $("directoryError").textContent = name ? "当前范围已有同名项" : "请输入名称";
        if (name) {
          const locate = document.createElement("button");
          locate.type = "button";
          locate.textContent = "定位已有项";
          locate.onclick = () => [...host.querySelectorAll(".directory-item")].find(button => button.textContent === name && button.closest(".directory-column") === form.closest(".directory-column"))?.scrollIntoView({ block: "nearest" });
          $("directoryError").append(" ", locate);
        }
        return;
      }
    }
    const names = mode === "remove" ? [] : mode === "batch"
      ? batchRows(field, value).filter(row => row.status === "将新增").map(row => row.name) : [value.trim()];
    const submit = form.querySelector('button:not([type])');
    submit.disabled = true;
    run(async () => {
      try { await save(field, names, old, $("directoryMigration")?.value); }
      finally { submit.disabled = false; }
    });
  };
}
action("manageCatalog", () => manageDirectory());
function applyTableText() {
  const preference = $("tableText").value;
  $("libraryView").classList.toggle("large-table-text", preference === "large");
  localStorage.setItem("tableText", preference);
}
$("tableText").value = localStorage.getItem("tableText") === "large" ? "large" : "standard";
$("tableText").onchange = applyTableText;
applyTableText();
async function init() {
  $("settingsVersion").textContent = "v" + (await api.version());
  await load();
  $("tree").querySelector("button")?.click();
}
run(init);
