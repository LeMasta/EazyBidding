const ExcelJS=require('exceljs');const mammoth=require('mammoth');const fs=require('node:fs');
const columns={line:['产品线'],product:['产品','产品名称'],category:['功能分类','分类'],level:['参数级别','级别'],content:['参数内容','技术参数','技术要求','参数','功能描述'],requirement:['参数要求'],stars:['推荐指数'],notes:['备注'],proofHint:['证明材料']};
const importHeaders = ["序号", "产品线", "产品", "功能分类", "参数级别", "参数内容", "参数要求", "证明材料", "推荐指数", "备注"];
const dataSheet = "填写参数";
const instructionsSheet = "EazyBidding填写说明";

async function writeImportTemplate(file) {
  const workbook = new ExcelJS.Workbook();
  const data = workbook.addWorksheet(dataSheet, { views: [{ state: "frozen", ySplit: 1 }] });
  const examples = workbook.addWorksheet("填写示例");
  for (const sheet of [data, examples]) {
    sheet.columns = importHeaders.map((header, index) => ({ header, width: index === 5 ? 56 : index === 0 ? 8 : 20 }));
    sheet.getRow(1).font = { bold: true };
  }
  data.dataValidations.add("I2:I10000", {
    type: "whole", operator: "between", formulae: [0, 3], allowBlank: true,
    showErrorMessage: true, error: "请输入 0 到 3 的整数",
  });
  examples.addRow([1, "网络安全", "示例防火墙", "日志审计", "重要", "支持按时间检索日志。\n支持导出查询结果。", "提供检测报告", "检测报告.pdf", 0, "内部示例"]);
  examples.addRow([2, "基础设施", "示例交换机", "", "", "支持链路聚合。", "", "", 2, ""]);
  const guide = workbook.addWorksheet(instructionsSheet);
  guide.getColumn(1).width = 100;
  for (const line of [
    "请在「填写参数」工作表录入。示例和说明工作表不会入库。",
    "产品与参数内容必填。其余字段可空。推荐指数填写 0–3 的整数。",
    "序号用于源文件核对。Word 输出按最终文档顺序编号。",
    "证明材料列可填写待关联的文件名。入库后在参数编辑中选择实际的本地文件。",
  ]) guide.addRow([line]);
  await workbook.xlsx.writeFile(file);
}

function mapRows(rows){const first=rows.findIndex(row=>row.some(v=>columns.content.includes(String(v).trim())));if(first<0)return rows.filter(r=>r.some(Boolean)).map(r=>({content:r.filter(Boolean).join(' '),stars:1}));const header=rows[first].map(x=>String(x).trim());return rows.slice(first+1).map((row,index)=>{const result={sourceRow:first+index+2};for(const [k,names]of Object.entries(columns)){const i=header.findIndex(h=>names.includes(h));if(i>=0)result[k]=String(row[i]??'');}return result;}).filter(r=>r.content);}
async function parse(file){if(/\.xlsx$/i.test(file)){const w=new ExcelJS.Workbook();await w.xlsx.readFile(file);const result=[];w.eachSheet(s=>{if(w.getWorksheet(instructionsSheet)&&s.name!==dataSheet)return;const rows=[];s.eachRow({includeEmpty:true},r=>rows.push(Array.from({length:s.columnCount},(_,i)=>r.getCell(i+1).text)));result.push(...mapRows(rows).map(row=>({...row,source:row.sourceRow ? s.name + " · 第 " + row.sourceRow + " 行" : s.name})));});return result;}
if (/\.docx$/i.test(file)) {
  const { value } = await mammoth.convertToHtml({ path: file });
  const decode = html => html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
  const rows = [];
  const headings = [];
  const blocks = value.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>|<h([1-6])[^>]*>([\s\S]*?)<\/h\2>|<(p|li)\b[^>]*>([\s\S]*?)<\/\4>/gi);
  for (const [position, block] of [...blocks].entries()) {
    if (block[2]) {
      const depth = Number(block[2]);
      headings.length = depth;
      headings[depth - 1] = decode(block[3]);
      continue;
    }
    const source = [...headings.filter(Boolean), "段块 " + (position + 1)].join(" › ");
    if (block[1]) {
      const cells = [...block[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(row =>
        [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(cell => decode(cell[1])));
      rows.push(...mapRows(cells).map(row => ({ ...row, source })));
    } else {
      const content = decode(block[5]);
      if (content) rows.push({ content, source, stars: 1 });
    }
  }
  return rows;
}
if(/\.json$/i.test(file))return JSON.parse(fs.readFileSync(file,'utf8'));throw Error('请选择 .docx 或 .xlsx 文件，旧版 .doc/.xls 请先另存为新格式');}
module.exports={parse,mapRows,writeImportTemplate};
