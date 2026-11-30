const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {Store}=require('../electron/store.cjs');const {pack,merge,read}=require('../electron/packages.cjs');const {mapRows,parse}=require('../electron/import.cjs');
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eb-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('持久化、模糊多词筛选、星级和回收站',t=>{const s=new Store(temp(t));const a=s.create({product:'防火墙',content:'支持 日志 检索',stars:3});assert.equal(s.search('日志 检索',{stars:'3'}).length,1);assert.equal(s.search('不存在').length,0);s.trash([a.id]);assert.equal(s.search().length,0);assert.equal(s.search('',{},true).length,1);s.trash([a.id],false);assert.equal(new Store(s.dir).search().length,1);});
test('资料包附件跨电脑迁移，保留或替换已有条目',t=>{const root=temp(t);const s=new Store(path.join(root,'a'));const r=s.create({product:'产品A',content:'能力',notes:'内部',stars:3});const source=path.join(root,'证据.txt');fs.writeFileSync(source,'证据');s.addAttachment(r.id,source);const zip=path.join(root,'share.ebid');pack(s,zip,[r.id],{notes:false});const other=new Store(path.join(root,'b'));merge(other,zip);assert.equal(other.data.rows[0].notes,'');assert.equal(fs.readFileSync(other.attachment(r.id,other.data.rows[0].attachments[0].id).file,'utf8'),'证据');other.update(r.id, other.data.rows[0].version, {...other.data.rows[0],content:'本地改动'});merge(other,zip,'new');assert.equal(other.data.rows[0].content,'本地改动');merge(other,zip,'replace');assert.equal(other.data.rows[0].content,'能力');assert.equal(read(zip).data.rows.length,1);});
test('拒绝缺少必填字段的参数',t=>{const s=new Store(temp(t));assert.throws(()=>s.create({content:'参数'}));assert.equal(s.data.rows.length,0);});
test('Excel 自动表头识别及 Word 本地解析',async t=>{assert.equal(mapRows([['产品','参数内容','参数要求'],['A','支持检索','需证书']])[0].requirement,'需证书');const dir=temp(t);const {Document,Packer,Paragraph}=require('docx');const file=path.join(dir,'source.docx');fs.writeFileSync(file,await Packer.toBuffer(new Document({sections:[{children:[new Paragraph('支持本地检索'),new Paragraph('支持日志查询')]}]})));assert.equal((await parse(file)).length,2);const Excel=require('exceljs');const w=new Excel.Workbook();const s=w.addWorksheet('参数');s.addRow(['产品','参数内容']);s.addRow(['A','功能']);const x=path.join(dir,'source.xlsx');await w.xlsx.writeFile(x);assert.equal((await parse(x))[0].product,'A');});

test("创建拒绝现有 ID，更新只影响指定条目", t => {
  const root = temp(t);
  const store = new Store(root);
  const proof = path.join(root, "proof.txt");
  fs.writeFileSync(proof, "测试附件");
  const a = store.create({product:"A", content:"原文", notes:"备注", stars:0}, [proof]);
  assert.throws(() => store.create({...a, content:"覆盖"}));
  assert.throws(() => store.create({product:"B", content:"草稿"}, [path.join(root, "missing")]));
  const b = store.create({product:"B", content:"新增"});
  assert.notEqual(a.id, b.id);
  assert.throws(() => store.update("missing", 1, b));
  store.update(b.id, b.version, {...b, content:"修改"});
  assert.throws(() => store.update(b.id, b.version, b));
  const reopened = new Store(root);
  assert.equal(reopened.data.rows.length, 2);
  assert.deepEqual(reopened.data.rows.find(row => row.id === a.id), a);
  assert.equal(fs.readFileSync(reopened.attachment(a.id, a.attachments[0].id).file,"utf8"),"测试附件");
});
