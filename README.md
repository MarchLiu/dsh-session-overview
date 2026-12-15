# dsh-session-overview

DSH（DeepSeek Harness）Web 端插件「会话状态总览 / Session overview」：在左侧全局入口放置红绿灯图标，点击打开会话仪表盘页，集中查看本机会话的状态、工作区与更新时间。

## 功能

- **侧栏红绿灯图标**：纯黑白造型，有未完成类别未读时点亮对应灯——绿灯 = 已完成未读，红灯 = 中断/失败未读，黄灯 = 等待交互；多种未读同时亮多盏灯；无未读时保持单色未亮。tooltip/aria 提示各类数量（统计不随面板勾选变化）。
- **持久化的中断/失败追踪**（Host 半端）：监听 `session/event` 的 turn 生命周期，把每会话最近一次 turn 的结局写入 `$DSH_HOME/storages/dsh-session-overview/state.json`（原子写入、损坏自愈、失败不拖累宿主）。**Host 重启后中断/失败未读不会从总览消失**；重启前仍为 running 的记录视为崩溃中断。打开会话即自动 ack 对应异常记录（主视图出现该会话时生效）。
- **分类勾选过滤**（收在「显示选项」下拉中，默认勾选全部未读类别）：
  - 等待交互（黄，默认选中）——有待处理的交互请求即视为未读
  - 中断未读（红，默认选中）——持久 outcome 为 interrupted，或重启后 running 记录/崩溃遗留 open turn
  - 失败未读（红，默认选中）——持久 outcome 为 failed，或原生完成失败未读
  - 已完成未读（绿，默认选中）
  - 正在运行的会话（默认选中）——正在执行的会话单列一组，但**不计入任何未读提醒/角标/红绿灯**
  - 已完成已读 / 已完成已归档（默认不选中）
  - 显示子代理会话（默认不选中）
- **分组展示**：表格按状态分节渲染，节标题带计数——等待交互 → 中断/失败未读 → 已停止的未读会话 → **正在运行的会话** → 已停止的已读会话 → 已归档会话；「正在运行的会话」正好夹在已停止的未读与已读两组之间。组内按最后更新时间从新到旧；分节顺序跟随排序分组（`groupOfCategory`），无第二份手工维护的顺序。
- **分页渲染**：初始渲染前 100 行，「显示更多」每次追加 200 行。
- **状态与高亮**：运行中 / 空闲 / 已完成未读 / 中断未读 / 失败未读 / 等待交互；未读行加粗标题并带类别色圆点；已归档行半透明。
- **点击行跳转**到对应会话；页面打开时刷新会话列表与 outcome 状态，相对时间每分钟自动刷新。
- **创建时间列**：当前显示 `-`。线上会话列表契约尚未投影 `createdAt`；代码已做运行时探测。

数据来自 DSH 本机会话存储与宿主 API（`useSessions`、`useSessionStatus`、`useWorkspaces`、`row.projectionValues.turnBoundary`）+ 本插件 Host 半端持久化的 turn outcome 表；浏览器端经同源路由 `GET/POST /session-overview/state` 读写，路由不可用时静默降级为原生状态 + turnBoundary 兜底，不报错。

## 结构

```
client.js               客户端插件（纯 React.createElement，无构建步骤）——页面与侧栏红绿灯入口
index.js                Host 侧入口：session/event 监听、state.json 持久化、/session-overview 路由
lib/session-derive.mjs  共享纯逻辑（turn 归类、ack、类别派生）——client.js 内嵌同一文本的副本
tests/                  node:test 测试（derive/host/文本同步）
cordis.patch.yml        Cordis bundle patch，声明插件 id 与名称
package.json            插件包元数据与 dsh 字段（注入列表）
locale/zh|en.json       插件市场元信息
docs/DETAIL.md          插件详情页说明
icon.svg                插件市场图标
```

> `client.js` 无法 import（宿主按纯脚本求值），`lib/session-derive.mjs` 的正文被原样内嵌在
> `// ==SHARED-LOGIC-BEGIN==` / `// ==SHARED-LOGIC-END==` 之间。改逻辑请改 lib 后重新嵌入，
> `tests/sync.test.mjs` 会校验两处一致。

## 安装

从 npm 安装（公开包 `@mars.liu/dsh-session-overview`），作为 DSH 个性化页面插件装入 web profile：

```bash
dsh plugin --profile web add @mars.liu/dsh-session-overview
```

本地开发时可改用 link 指向仓库：

```bash
dsh plugin --profile web add link:/Users/mars/jobs/dsh-session-overview
```

安装后还需把包名加入 web profile `package.json` 的 `dsh.profile.bundles` 启用列表，并重启 DSH Web。

> 当前的安装方式：web profile 以 `link:/Users/mars/jobs/dsh-session-overview` 链接本仓库（包名 `@mars.liu/dsh-session-overview`）。`client.js` 改动经插件 HMR 或刷新页面生效；`index.js`（Host 半端）改动需重载插件（Plugin Manager 中重新启用）或重启 DSH 后生效。

## 开发提示

- `client.js` 是单文件脚本，无 JSX；改完可用 `node --check`（拷成 `.mjs`）校验语法。
- 测试：`npm test`（`node --test tests/`），覆盖 turn/end 归类、重启后 running 视为中断、异常 unread 持久化与 ack、路由输入校验、客户端类别合并优先级、共享逻辑文本同步。
- 所有文案在 `client.js` 顶部的 `zh` / `en` 字典里同步维护。

## 已知限制

- 创建时间暂无数据源（见上）。
- 过滤/排序选项为页面内临时状态，刷新后回到默认（全部未读类别）。
- `turn/end` 的 `interrupted` 是宿主在崩溃修复时补写的事件：未装 auto-resume 且日志未被冷读修复的会话，重启后靠 `turnBoundary.openTurnStartSeq` 兜底识别，打开一次即 ack 落碑。
- ack 走乐观更新：POST 未到达 Host（如 Host 半端未重载）时本页内静默，刷新后以持久状态为准。
