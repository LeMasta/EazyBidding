const { AlignmentType, Document, Footer, PageNumber, Paragraph, TextRun, Packer, LevelFormat } = require("docx");
const { settings, productGroups } = require("../ui/tender-layout.js");

function text(value, eastAsia, points, bold = false) {
  return String(value || "").split(/\r?\n/).map((line, index) => new TextRun({
    text: line, break: index ? 1 : undefined, bold,
    font: { ascii: "Times New Roman", hAnsi: "Times New Roman", eastAsia },
    size: Math.round(points * 2),
  }));
}

function buildTenderDocument(task, source) {
  const config = settings(source);
  const groups = productGroups(task.rows);
  const numbering = groups.map((_, index) => ({
    reference: "clauses-" + index,
    levels: [{
      level: 0, format: LevelFormat.DECIMAL, text: "%1.", start: 1, alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 425, hanging: 425 } },
        run: { font: "宋体", size: 22 } },
    }],
  }));
  numbering.unshift({
    reference: "products",
    levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", start: 1, suffix: "space",
      alignment: AlignmentType.LEFT }],
  });
  const spacing = { line: Math.round(240 * config.lineSpacing) };
  const children = [new Paragraph({
    alignment: AlignmentType.CENTER, keepNext: true, spacing,
    children: text(task.title || "招标参数", config.headingFont, config.titleSize, true),
  })];
  for (const [index, group] of groups.entries()) {
    children.push(new Paragraph({
      heading: "Heading2", keepNext: true, keepLines: true,
      numbering: { reference: "products", level: 0 },
      spacing: { before: 200, after: 200, line: 240 },
      children: text(group.product, config.headingFont, config.productSize, true),
    }));
    for (const row of group.rows) {
      children.push(new Paragraph({
        alignment: AlignmentType.JUSTIFIED, spacing,
        numbering: { reference: "clauses-" + index, level: 0 },
        children: text(row.content, config.bodyFont, config.bodySize),
      }));
      if (config.includeRequirements && row.requirement?.trim()) children.push(new Paragraph({
        indent: { firstLine: 480 }, alignment: AlignmentType.JUSTIFIED, spacing,
        children: text(row.requirement, config.bodyFont, config.bodySize),
      }));
    }
  }
  const document = new Document({
    numbering: { config: numbering },
    sections: [{
      properties: { page: { size: { width: 11907, height: 16840 }, margin: {
        top: Math.round(config.verticalMargin * 567), bottom: Math.round(config.verticalMargin * 567),
        left: Math.round(config.horizontalMargin * 567), right: Math.round(config.horizontalMargin * 567),
        header: 737, footer: 737,
      } } },
      footers: { default: new Footer({ children: [new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ children: [PageNumber.CURRENT], font: "Times New Roman" })],
      })] }) },
      children,
    }],
  });
  return Packer.toBuffer(document);
}
module.exports = { buildTenderDocument };
