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
                  `<button data-product="${esc(product)}" data-line="${esc(line === "未分产品线" ? "" : line)}" class="${$("product").value === product ? "active" : ""}">${esc(product)}<span>${live.filter((r) => r.product === product && (r.line || "未分产品线") === line).length}</span></button>`,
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
        ? (a, b) => a.product.localeCompare(b.product, "zh-CN")
        : (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  );
  state.rows = rows;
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
  const groups = new Map();
  for (const row of rows) {
    const heading = $("product").value
      ? row.category
      : [row.line, row.product, row.category].filter(Boolean).join(" / ");
    if (!groups.has(heading)) groups.set(heading, []);
    groups.get(heading).push(row);
  }
  const renderRow = (r) =>
    `<tr data-id="${esc(r.id)}" class="${state.selected.has(r.id) ? "selected" : ""}"><td class="check-col"><input type="checkbox" data-select="${esc(r.id)}" aria-label="选择 ${esc(r.product)} 参数" ${state.selected.has(r.id) ? "checked" : ""}></td><td><div class="excerpt">${esc(r.content)}</div></td><td>${esc(r.requirement || "—")}</td><td>${esc(r.level || "—")}</td><td><span class="stars">${"★".repeat(r.stars)}<span class="muted">${"☆".repeat(3 - r.stars)}</span></span></td><td><span class="attachment-count">${r.attachments.length ? r.attachments.length + " 份" : "—"}</span></td><td class="row-actions"><button data-edit="${esc(r.id)}">${deleted ? "查看" : "编辑"} →</button></td></tr>`;
  $("rows").innerHTML = [...groups].map(([heading, items]) =>
    (heading ? `<tr class="parameter-group"><th colspan="7">${esc(heading)}</th></tr>` : "") +
    items.map(renderRow).join("")
  ).join("");
  for (const button of $("rows").querySelectorAll("[data-edit]")) {
    button.onclick = () => run(() => openEditor(state.all.find(row => row.id === button.dataset.edit)));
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
    if ($("emptyNew")) action("emptyNew", () => openEditor());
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
  $("generate").hidden = $("new").hidden = deleted;
  $("generate").disabled = !state.selected.size;
}
async function resetFilters() {
  for (const k of ["search", "line", "product", "category", "level", "stars"])
    $(k).value = "";
  state.page = 1;
  catalog();
  await refresh();
}
const viewInfo = {
  library: [
    "参数库",
    "PARAMETER LIBRARY",
    "集中维护产品参数，将可靠的产品能力转化为标准化文档。",
  ],
  recycle: [
    "回收站",
    "RECYCLE BIN",
    "删除的参数可在这里恢复，原有证明材料会一同保留。",
  ],
  import: [
    "导入中心",
    "IMPORT CENTER",
    "从已有资料中提取参数，校正后再写入本地资料库。",
  ],
  preview: [
    "文档工作台",
    "DOCUMENT WORKSPACE",
    "组合条目、调整内容，生成适合当前项目的标准化文档。",
  ],
  data: [
    "设置",
    "DATA & BACKUP",
    "分享资料、保留备份，让本地参数库安全有序地流转。",
  ],
};
async function navigate(view) {
  if (!(await closeEditor())) return false;
  const switchedTrash = currentDeleted() !== (view === "recycle");
  state.view = view;
  document.body.dataset.view = view;
  for (const [key, id] of Object.entries({
    library: "libraryView",
    recycle: "libraryView",
    import: "importView",
    preview: "previewView",
    data: "dataView",
  }))
    if (key !== "recycle")
      $(id).hidden = key !== (view === "recycle" ? "library" : view);
  document
    .querySelectorAll(".nav")
    .forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  const [heading, eyebrow, subtitle] = viewInfo[view];
  $("heading").textContent = heading;
  $("breadcrumb").textContent = heading;
  $("eyebrow").textContent = eyebrow;
  $("subtitle").textContent = subtitle;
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
    renderPreview();
    await tasks();
  }
  if (view === "library" || view === "recycle") {
    catalog();
    await refresh();
  }
  document.querySelector("main").scrollTop = 0;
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
  backToLibrary: "library",
}))
  action(id, () => navigate(view));
action("resetTree", async () => {
  await navigate("library");
  await resetFilters();
});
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
async function openEditor(row) {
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
        await openEditor({ line, product, stars: 0 });
      });
    };
    return;
  }
  function catalogField(key) {
    return `<label class="field">${labels[key]}<select name="${key}" ${key === "product" ? "required" : ""}></select></label>`;
  }
  state.current = r;
  state.drawerDirty = false;
  const readonly = currentDeleted() && !!r.id;
  $("detail").innerHTML =
    `<div class="drawer-heading"><div><h2>${readonly ? "已删除的参数" : r.id ? "编辑参数" : "新增参数"}</h2><p class="muted">${readonly ? "恢复后可继续编辑" : "带 * 为必填项，修改后点击保存"}</p></div><button id="closeEditor" class="icon-button" aria-label="关闭编辑面板">×</button></div><form id="editForm">${!r.id ? '<div class="proof-command"><button type="button" id="saveAndAttach" class="button small">添加证明材料</button><ul id="pendingProof"></ul></div>' : ""}<div class="drawer-body"><section class="form-section"><details ${r.product ? "" : "open"}><summary>归属 · ${[r.line, r.product, r.category].filter(Boolean).map(esc).join(" › ") || "请选择产品"} · 更改归属</summary><div class="form-grid">${["line", "product", "category"].map(catalogField).join("")}</div></details></section><section class="form-section"><div class="form-section-title">参数与要求</div>${field("content", r.content, true)}${field("requirement", r.requirement)}<div class="form-grid">${catalogField("level")}${field("stars", r.stars)}</div><details><summary>内部备注</summary>${field("notes", r.notes)}</details></section><section class="form-section"><div class="form-section-title">证明材料</div>${r.id ? `<button type="button" id="addFiles" class="button small" ${readonly ? "disabled" : ""}>＋ 添加文件</button><div id="files"></div>` : ""}</section></div><div class="drawer-footer">${r.id && !readonly ? '<button type="button" id="copy" class="text-button">复制为新参数</button>' : ""}<div class="spacer"></div><button type="button" id="cancelEdit" class="button">${readonly ? "关闭" : "取消"}</button>${readonly ? "" : '<button type="button" id="saveNext" class="button">保存并新增</button><button id="saveEdit" class="button primary">保存参数</button>'}</div></form>`;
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
  const save = async (next) => {
    if (!$("editForm").reportValidity()) return;
    const data = Object.fromEntries(new FormData($("editForm")));
    if (!data.product.trim() || !data.content.trim())
      throw Error("产品名称和参数内容不能为空");
    await busy($("saveEdit"), "保存中…", async () => {
      const saved = await api.save({ ...data, id: r.id }, pending.map(file => file.index));
      state.drawerDirty = false;
      await load();
      $("line").value = saved.line;
      catalog();
      $("product").value = saved.product;
      catalog();
      $("category").value = saved.category;
      for (const id of ["search", "level", "stars"]) $(id).value = "";
      state.page = 1;
      await refresh();
      if (next)
        await openEditor({
          line: saved.line,
          product: saved.product,
          category: saved.category,
          stars: saved.stars,
          level: saved.level,
        });
      else {
        setDrawer(false);
      }
      toast("参数已保存");
    });
  };
  if (readonly) {
    $("editForm")
      .querySelectorAll("input,select,textarea")
      .forEach((el) => (el.disabled = true));
    $("editForm").onsubmit = (e) => e.preventDefault();
  } else {
    $("editForm").onsubmit = (e) => {
      e.preventDefault();
      run(() => save(false));
    };
    action("saveNext", () => save(true));
    if (r.id)
      action("copy", async () => {
        const data = Object.fromEntries(new FormData($("editForm")));
        if (
          state.drawerDirty &&
          !(await ask(
            "复制当前内容？",
            "当前编辑内容将复制为一条新参数，原条目保持不变。",
            "继续复制",
          ))
        )
          return;
        state.drawerDirty = false;
        await openEditor({ ...data, id: undefined });
      });
  }
  if (!r.id) {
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

  if (r.id) {
    renderFiles(r, readonly);
    if (!readonly)
      action("addFiles", async () => {
        if (state.drawerDirty) throw Error("请先保存文字修改，再添加证明材料");
        await api.addFiles(r.id);
        await load();
        state.drawerDirty = false;
        await openEditor(state.all.find((x) => x.id === r.id));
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
    : '<div class="attachment-empty">暂无证明材料，点击“添加文件”关联本地资料。</div>';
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
              await openEditor(state.all.find((x) => x.id === row.id));
            }
          })),
    );
}
action("new", () => openEditor());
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
  if ($("emptyDocAdd")) action("emptyDocAdd", () => navigate("library"));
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
action("addToDoc", addToDocument);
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
            $("custom").value = t.custom ? "custom" : "default";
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
  $("importSummary").textContent = `识别到 ${state.importRows.length} 条`;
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
    `<p>${esc(label)}，共 ${ids.length} 条参数。证明材料会随资料包一同保存，对方无需匹配文件路径。</p><label class="option-row"><input id="shareFiles" type="checkbox" checked>包含证明材料</label><label class="option-row"><input id="shareNotes" type="checkbox">包含内部备注</label><label class="option-row"><input id="shareStars" type="checkbox" checked>包含推荐指数</label><div class="modal-actions"><button id="confirmExport" class="button primary">导出 .ebid 资料包</button></div>`,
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
  if (state.drawerDirty || state.docDirty || state.importRows.length) {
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
function manageDirectory(levels = false) {
  const source = [...state.all, ...catalogEntries];
  const actions = [];
  function button(label, field, context = {}, old) {
    actions.push({ field, ...context, old });
    return `<button class="button small" data-catalog-action="${actions.length - 1}">${esc(label)}</button>`;
  }
  function item(name, field, context, children = "") {
    return `<li><details open><summary>${esc(name || "未分产品线")}</summary>
      <div class="catalog-node-actions">${name ? button("改名", field, context, name) + button("删除", field, {...context, remove: true}, name) : ""}
      ${children.split("<ul>")[0]}</div>${children.includes("<ul>") ? children.slice(children.indexOf("<ul>")) : ""}</details></li>`;
  }
  const lines = [...new Set(source.map(row => row.line).filter(line => line !== undefined))];
  const tree = levels
    ? unique(source.map(row => row.level)).map(level => item(level, "level", {})).join("")
    : lines.map(line => {
      const products = source.filter(row => row.line === line);
      return item(line, "line", {}, button("添加产品", "product", { line }) + "<ul>" +
        unique(products.map(row => row.product)).map(product =>
          item(product, "product", { line }, button("添加分类", "category", { line, product }) + "<ul>" +
            unique(products.filter(row => row.product === product).map(row => row.category))
              .map(category => item(category, "category", { line, product })).join("") + "</ul>")
        ).join("") + "</ul>");
    }).join("");
  modal(levels ? "参数级别管理" : "产品目录管理",
    button(levels ? "新增级别" : "新建产品线", levels ? "level" : "line") +
    '<ul class="catalog-tree">' + tree + '</ul><div id="catalogEditor"></div>');
  $("modalBody").onclick = event => {
    const summary = event.target.closest(".catalog-tree summary");
    if (summary && !summary.parentElement.classList.contains("catalog-current")) {
      event.preventDefault();
      summary.parentElement.open = true;
      $("modalBody").querySelector(".catalog-current")?.classList.remove("catalog-current");
      summary.parentElement.classList.add("catalog-current");
    }
    const index = event.target.dataset.catalogAction;
    if (index === undefined) return;
    const operation = actions[Number(index)];
    const host = $("catalogEditor");
    event.target.after(host);
    host.innerHTML = `<form><label>${operation.remove ? "确认删除「" + esc(operation.old) + "」" : "名称"}</label>
      ${operation.remove ? "" : operation.old ? '<input name="names" required value="' + esc(operation.old) + '">' : '<input name="names" required><button type="button" id="pasteCatalog" class="button small">批量粘贴</button>'}
      <p id="catalogPreview" aria-live="polite"></p><button class="button primary">确认</button></form>`;
    if ($("pasteCatalog")) $("pasteCatalog").onclick = () => {
      const input = host.querySelector('[name="names"]');
      const textarea = document.createElement("textarea");
      textarea.name = "names";
      textarea.required = true;
      textarea.placeholder = "每行一个名称，可粘贴 Excel 一列";
      textarea.value = input.value;
      input.replaceWith(textarea);
      $("pasteCatalog").remove();
      textarea.focus();
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const namesFor = form => operation.remove ? [] : form.elements.names.value.split(/\r?\n/)
      .map(name => name.trim()).filter(Boolean);
    const existing = new Set(source.filter(row =>
      (!("line" in operation) || row.line === operation.line) &&
      (!("product" in operation) || row.product === operation.product))
      .map(row => row[operation.field]).filter(Boolean));
    host.oninput = event => {
      const names = namesFor(event.target.form);
      const unique = [...new Set(names)];
      const known = unique.filter(name => name !== operation.old && existing.has(name));
      const scope = [operation.line, operation.product].filter(Boolean).join(" › ") || "根级";
      $("catalogPreview").textContent = `${scope} · 可提交 ${unique.length - known.length} 项 · 输入重复 ${names.length - unique.length} 项 · 已有 ${known.length} 项${known.length ? "（" + known.join("、") + "）" : ""}`;
    };
    host.querySelector("form").onsubmit = event => {
      event.preventDefault();
      const names = [...new Set(namesFor(event.target))].filter(name => name === operation.old || !existing.has(name));
      if (!operation.remove && !names.length) return;
      run(async () => {
        await api.editCatalog({ ...operation, names });
        await load();
        manageDirectory(levels);
      });
    };
    host.scrollIntoView({ block: "nearest" });
    host.querySelector("input, textarea, button")?.focus();
  };
}
action("manageCatalog", () => manageDirectory());
action("manageLevels", () => manageDirectory(true));
function applyTableText() {
  const preference = $("tableText").value;
  $("libraryView").classList.toggle("large-table-text", preference === "large");
  localStorage.setItem("tableText", preference);
}
$("tableText").value = localStorage.getItem("tableText") === "large" ? "large" : "standard";
$("tableText").onchange = applyTableText;
applyTableText();
async function init() {
  $("settingsVersion").textContent = $("version").textContent = "v" + (await api.version());
  await load();
  $("tree").querySelector("button")?.click();
}
run(init);
