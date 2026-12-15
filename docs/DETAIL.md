# 会话状态总览 / Session overview

在左侧全局入口栏添加「会话总览」红绿灯入口。点击后主区域打开会话仪表盘页，集中列出本机会话及其状态；图标本体是红绿灯：有已完成未读亮绿灯、有中断/失败未读亮红灯、有等待交互亮黄灯（可同时多盏），全部无未读时保持黑白未亮。

## 功能

- 列表列：会话标题、所属工作区（未归属时显示工作目录）、状态、创建时间（占位 `-`）、最后更新（相对时间，每分钟刷新）。
- 顶部汇总当前过滤后的会话数量，以及「已完成未读」「中断/失败未读」「等待交互」三类的全量计数。
- 状态：运行中 / 空闲 / 已完成未读（绿）/ 中断未读（红）/ 失败未读（红）/ 等待交互（黄）。
- 已归档会话半透明显示并带「已归档」标签；归档会话只进已归档分类。

## 持久化的中断/失败追踪

Host 半端监听每个会话的 turn 生命周期，把最近一次 turn 的结局（running/completed/interrupted/failed）写入 `$DSH_HOME/storages/dsh-session-overview/state.json`（原子写入、损坏自愈、失败不影响宿主）。因此：

- Host 重启后，中断与失败的未读会话**不会从总览消失**；
- 重启前仍是 running 的记录视为崩溃中断（interrupted unread）；
- 日志未修复的崩溃会话由 `turnBoundary.openTurnStartSeq` 兜底识别；
- 在任意入口打开该会话（进入主视图）即自动确认（ack）异常记录。

浏览器端经同源路由 `GET/POST /session-overview/state` 读取与确认；路由不可用时静默降级为宿主原生阅读状态 + turnBoundary 兜底，页面与图标不受影响。

## 过滤与排序

「显示选项」按钮展开下拉勾选列表（默认勾选全部未读类别）：

| 选项 | 默认 | 语义 |
|---|---|---|
| 已完成未读 | ✅ | 非运行、原生 completed unread、无异常 outcome，未归档 |
| 中断未读 | ✅ | 持久 outcome 为 interrupted 未确认，或崩溃遗留 open turn |
| 失败未读 | ✅ | 持久 outcome 为 failed 未确认，或原生完成失败未读 |
| 等待交互 | ✅ | 存在待处理交互请求（视为未读） |
| 未完成 | ⬜ | 正在执行（running） |
| 已完成已读 | ⬜ | 非运行、已读或空闲、未归档 |
| 已完成已归档 | ⬜ | 任意已归档会话（归档未读只归此类） |
| 显示子代理会话 | ⬜ | 默认隐藏 `origin === 'subagent'` 的子代理会话 |

- 行满足任一勾选类别即显示；全部不勾选时显示「请至少勾选一个类别」。
- 排序分组：等待交互 → 中断/失败未读 → 已完成未读 → 正在执行 → 已完成已读 → 已归档，组内按 `updatedAt` 从新到旧。
- 分页渲染：初始 100 行，底部「显示更多」每次追加 200 行；切换勾选项重置分页。

## 数据与交互

数据来自 DSH 本机会话存储（Host 会话列表、阅读状态表、工作区归档集合、turnBoundary 投影）与本插件 Host 半端的 outcome 表；页面打开时刷新会话列表，之后随宿主流与 30 秒轮询实时更新。点击任意一行回到该会话的对话页面；点击外部或按 Esc 关闭下拉。

创建时间列：当前线上会话列表契约没有 `createdAt` 投影，列内显示 `-`；代码中已做字段探测，未来宿主补齐会自动显示。

卸载本插件只移除其入口、页面与路由，不影响会话数据；已写入的 `state.json` 留在原地，重装后继续使用。

---

Adds a **traffic-light Sessions entry** to the global left sidebar: green lamp for completed unread, red for interrupted/failed unread, amber for sessions waiting for input — several may be lit at once, and the glyph stays monochrome while nothing is unread. The dashboard page lists sessions with workspace, status, last update, and created-time placeholder; filters live under a **Display options** dropdown (all unread categories selected by default, plus in-progress, completed read, archived, and an opt-in for subagent sessions). Rows are grouped waiting → interrupted/failed unread → completed unread → running → read → archived, sorted by last update within groups, rendered in pages of 100/200 rows.

The Host half persists every session's latest turn outcome (`running/completed/interrupted/failed`) under `$DSH_HOME/storages/dsh-session-overview/state.json`, so interrupted and failed sessions survive a Host restart, crash-orphaned turns are recognized through the `turnBoundary` projection fallback, and opening a session acknowledges its abnormal record. The browser reads and acknowledges through the same-origin `/session-overview/state` routes and degrades silently to native reading state when the routes are unavailable.
