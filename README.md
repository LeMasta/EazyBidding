# EazyBidding

Windows 本地招标参数工作台。业务资料不上传，联网仅用于主动检查和下载软件更新。

## 开发流程

GitHub 为正式代码来源。本地独立分支开发，检查后提交并推送，创建草稿 PR。合并与发布必须由用户明确授权。业务数据、附件、构建产物不进入仓库。

## 开发与构建

需要 Node.js 和 Windows。运行 `npm ci`，随后 `npm run dev`。检查运行 `npm run build` 和 `npm test`，安装包运行 `npm run dist:win`。

版本号以 package.json 为唯一来源。发布工作流仅手动执行，生成 GitHub 草稿 Release，由负责人审核后发布。

## 界面文案

新增界面文字应帮助用户识别对象、执行操作、判断后果或修正错误。把影响选择的信息放到相关操作处。
