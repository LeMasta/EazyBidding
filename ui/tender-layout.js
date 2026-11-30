(function () {
  const defaults = Object.freeze({
    kind: "tender-outline", headingFont: "黑体", bodyFont: "宋体",
    titleSize: 14, productSize: 18, bodySize: 12,
    verticalMargin: 2, horizontalMargin: 3, lineSpacing: 1.5, includeRequirements: true,
  });
  const fonts = ["宋体", "黑体", "微软雅黑", "仿宋", "楷体"];
  const ranges = {
    titleSize: [10, 36], productSize: [10, 36], bodySize: [8, 24],
    verticalMargin: [1, 4], horizontalMargin: [1, 4], lineSpacing: [1, 2.5],
  };
  function settings(source) {
    const value = { ...defaults };
    if (source?.kind !== defaults.kind) return value;
    for (const [key, [min, max]] of Object.entries(ranges)) {
      if (Number.isFinite(source[key]) && source[key] >= min && source[key] <= max) value[key] = source[key];
    }
    for (const key of ["headingFont", "bodyFont"]) if (fonts.includes(source[key])) value[key] = source[key];
    if (typeof source.includeRequirements === "boolean") value.includeRequirements = source.includeRequirements;
    return value;
  }
  function productGroups(rows) {
    const groups = [];
    for (const row of rows) {
      const key = JSON.stringify([row.line || "", row.product || ""]);
      const previous = groups.at(-1);
      if (previous?.key === key) previous.rows.push(row);
      else groups.push({ key, product: row.product || "未指定产品", rows: [row] });
    }
    return groups;
  }
  const layout = { defaults, fonts, ranges, settings, productGroups };
  if (typeof module === "object") module.exports = layout;
  else window.tenderLayout = layout;
})();
