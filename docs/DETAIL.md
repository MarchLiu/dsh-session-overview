# 会话状态总览 / Session overview

在左侧全局入口栏添加「会话总览」入口。点击后主区域打开会话仪表盘页，集中列出本机会话及其状态。

## 功能

- 列表列：会话标题、所属工作区（未归属时显示工作目录）、状态、创建时间（占位 `-`）、最后更新（相对时间，每分钟刷新）。
- 顶部汇总当前过滤后的会话数量，以及全量「已完成未读」数量提示。
- 状态：运行中 / 已完成未读 / 已完成出错 / 空闲。
- 已归档会话半透明显示并带「已归档」标签。

## 过滤与排序

「显示选项」按钮展开下拉勾选列表（默认只勾选「已完成未读」）：

| 选项 | 默认 | 语义 |
|---|---|---|
| 已完成未读 | ✅ | 非运行且 `completionUnread` 为真，且未归档 |
| 未完成 | ⬜ | 正在执行（running） |
| 已完成已读 | ⬜ | 非运行、已读或空闲、未归档 |
| 已完成已归档 | ⬜ | 任意已归档会话（归档未读只归此类） |
| 显示子代理会话 | ⬜ | 默认隐藏 `origin === 'subagent'` 的子代理会话 |

- 行满足任一勾选类别即显示；全部不勾选时显示「请至少勾选一个类别」。
- 排序分组：已完成未读 → 正在执行 → 已完成已读（未归档）→ 已完成已读（已归档），组内按 `updatedAt` 从新到旧。
- 分页渲染：初始 100 行，底部「显示更多」每次追加 200 行；切换勾选项重置分页。

## 数据与交互

数据来自 DSH 本机会话存储（Host 会话列表、阅读状态表与工作区归档集合），页面打开时刷新会话列表，之后随宿主流实时更新。点击任意一行回到该会话的对话页面；点击外部或按 Esc 关闭下拉。

创建时间列：当前线上会话列表契约没有 `createdAt` 投影，列内显示 `-`；代码中已做字段探测，未来宿主补齐会自动显示。

卸载本插件只移除其入口与页面，不影响会话数据。

Adds a **Sessions** entry to the global left sidebar opening a dashboard page. It lists sessions with workspace, status, last update, and created-time placeholder; filters live under a **Display options** dropdown (completed unread selected by default, plus in-progress, completed read, archived, and an opt-in for subagent sessions). Rows are grouped unread → running → completed read (unarchived) → completed read (archived), sorted by last update within groups, rendered in pages of 100/200 rows. Clicking a row returns to that session's conversation. Data comes from the DSH local session store and refreshes when the page opens; rows stay live afterwards.
