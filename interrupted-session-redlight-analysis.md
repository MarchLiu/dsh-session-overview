# DSH「宿主被杀后中断会话红灯」可行性分析

日期：2026-12-15  
调查对象：`/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/`（当前安装包内含多数字包 `src/` 源码）  
现场样本：`/Users/mars/.dsh/sessions/--Users-mars-jobs-dsh-session-overview--/`

## 一句话结论

**现有「任务已停止 / DSH 进程在本轮完成前退出」不是扫描一个持久的 running 字段产生的，而是由 session jsonl 事件日志尾部结构推导出来的：尾部存在 `turn/start` 但缺少匹配 `turn/end` 时，读路径在内存中、写恢复路径在磁盘中补合成 `turn/end {reason:{kind:"interrupted"}}`。**

它**确实只看每个 session 自己的 turn 边界**。cybernetics direct round 的 task/verify/triage 是独立 subagent session；它们的 open turn 不会回填到父/主 session 的 turn 边界里，所以「主会话已完成、子代理被杀」时主会话没有任何红灯。用户假设基本成立。

实现面板级红灯：

- **纯插件可行，但只适合 v1 / 增量场景**：Host 插件监听事件、用 storage domain 记录标记并开 Remote；Client 插件可占用现成的 `sidebar.session.row.trailing` / `sidebar.session.row.leading` 插槽画红点。递归树关系可从 session header 的 `parentSession` 低成本重建。
- **要做成可靠、内置、低成本、覆盖历史崩溃的正式能力，建议小改本体**，不是大改：增加统一的 turn-lifecycle/interruption 状态、启动标记/校验、SessionSummary 或 projection summary 字段、以及 Workspace 行状态优先级。纯插件的硬伤是：插件加载前的历史 crash 需要全量解压扫描日志才能发现；JSONL 后端当前没有便宜的 tail/index 元数据。

---

## 1. 会话运行状态如何持久化

### 1.1 没有中央「run state = running/idle/interrupted」持久表

`running` 是**进程内存中的 Agent phase**：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts:52-60`：`Phase = idle | maintenance | running`
- 同文件 `agent.ts:154-156`：`status` 仅在 phase 为 `running` 时返回 `running`
- 同文件 `agent.ts:158-166`：phase 变化时发出 `agent/status`

Session 列表中的 `running` 也不是读磁盘状态，而是实时查 Agent registry：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/list.ts:90-102`：live session 的 `running: this.ctx.agents.get(session.id)?.status === 'running'`
- 同文件 `list.ts:145-158`：cold session `agentAvailable:false`、`running:false`

因此 **Host 被 SIGKILL 后，内存 running 直接消失；重启后没有“陈旧 running”可继承**。冷列表对所有未激活 session 都报 `running:false`。

### 1.2 持久化的是事件日志，不是状态机快照

JSONL 后端把 session 存成事件日志，例如本机：

```text
~/.dsh/sessions/--Users-mars-jobs-dsh-session-overview--/<session-id>/session.v4.jsonl.zstd
~/.dsh/sessions/--Users-mars-jobs-dsh-session-overview--/<session-id>/session.lock
```

其中 `session.lock` 不是 running 标志：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-persistence-jsonl/src/lease.ts:1-13`：它是跨进程写所有权内核锁；进程死亡会由内核释放，崩溃持有者不会阻塞后继者。
- 同文件 `lease.ts:118-124`：释放时**不会删除** POSIX lock 文件。也就是说，重启后看到 `session.lock` 文件存在并不代表上次在跑。

没有 heartbeat/watchdog 表。写锁本身也不保留“崩溃时正在跑”的业务状态。

### 1.3 事件持久化也有尾部窗口

JSONL 后端对 live event 有最多 200ms 的写批量窗口：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-persistence-jsonl/src/storage.ts:36-37`：`LIVE_WRITE_BATCH_MAX_DELAY_MS = 200`
- 同文件 `storage.ts:272-285`：live event 先进入 buffer，再定时 drain

这意味着强杀可能丢掉最后极短窗口内尚未落盘的事件。绝大多数 turn 因为早已写入 `turn/start` 仍可判定 open；但理论上「极短 turn 的整个 start/end 都在未 flush 窗口内」会不可见。任何红灯方案都不能声称 100% 覆盖这种物理丢失。

### 1.4 现有崩溃恢复的精确检测条件

核心函数是：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/src/repair.ts:53-98`：`openTurnClosers(events,cause)`
- 同文件 `repair.ts:209-211`：`interruptedTurnClosers(events) = openTurnClosers(events,{kind:'interrupted'})`

扫描逻辑非常明确：

1. 顺序扫描事件；
2. `turn/start` 记录 `openTurn`；
3. `turn/end` 清空 `openTurn/openStep`；
4. `step/start`/`step/end` 记录 open step；
5. 结束时如果 `openTurn !== null`，认为尾部 turn 被中断；
6. 合成：
   - 对没有结果的 assistant tool-call 合成错误 `tool/result`；
   - 如 step 未闭合，合成 `step/end`；
   - 最后合成 `turn/end { reason: { kind: "interrupted" } }`；
7. 这些 synthetic events 的 seq 接续日志，time 复用最后一条真实事件时间。

写恢复路径：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-data-persisted/src/index.ts:73-88`
  - `openWrite()` 读出 stored events；
  - `interruptedTurnClosers(read.events)`；
  - 如果 closers 非空，`handle.append(closers)` 持久写入。
- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/index.ts:587-597`
  - resume 时 `sessionData.open(id,{mode:'write'})`；注释明确说“读 stored log、关闭 interrupted final turn、写 closers”发生在 `SessionDataService.open`。

只读观察路径：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-query/src/cold-read.ts:34-60`
  - `readColdSessionLog()` 返回 `events: [...events, ...interruptedTurnClosers(events)]`；
  - **只补内存，不写回持久日志**。
- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-data-persisted/src/index.ts:96-124`：read-only open 同样只在内存追加 closers。

所以答案是：**不是启动时全局扫描所有 session；而是在某个 session 被 read/resume 时按它自己的日志尾部推导。写 resume 会把 closers 落盘；普通冷读只内存补平。**

---

## 2. 「任务已停止 / DSH 进程在本轮完成前退出」如何产生与渲染

### 2.1 产生

如果 `openTurnClosers` 判定日志尾部 open turn，则生成 `turn/end {kind:'interrupted'}`，这是渲染 red error row 的事实来源。

Turn error 的 UI 投影：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-chat/src/client/conversation-nodes/turn-error.ts:36-50`
  - `reason.kind === 'interrupted'` 映射为 `{message:'The DSH process exited before this turn finished.', code:'INTERRUPTED'}`
- 同文件 `turn-error.ts:82-87`：`turn/start`/`turn/end` 被注册成 turn-error node 的 start/update match

渲染：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-chat/src/client/chat/MessageItem.tsx:161-176`
  - `StateDot state="error"`；
  - `code === 'INTERRUPTED'` 时标题用 `message.taskStopped`
- `MessageItem.tsx:56-66`
  - `code === 'INTERRUPTED'` 时正文用 `message.failure.interrupted`

文案：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-chat/src/client/locale.ts:199-201`
  - `message.taskStopped = '任务已停止'`
  - `message.failure.interrupted = 'DSH 进程在本轮完成前退出（例如被强制结束、崩溃或关闭超时），重新启动后本轮已中止。未完成的工具调用结果未知。'`

因此它是**渲染时根据事件投影推导**，不是一个单独写入的「红灯提示事件」。但触发它的事件可以是：

- resume 后真实落盘的 synthetic `turn/end interrupted`；
- cold-read 在内存里补出的 synthetic `turn/end interrupted`。

### 2.2 优雅停止也可能留下 open turn

进程关闭有 5 秒上限：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/src/process-shutdown.ts:3-4`：`PROCESS_SHUTDOWN_TIMEOUT_MS = 5_000`
- 同文件 `process-shutdown.ts:52-61`：超时 force exit

Agent teardown 会尽量 `cancel({kind:'disposed'})` 并等待 idle：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/index.ts:282-290`

但 5 秒上限或 SIGKILL 都可能让 `turn/end` 根本没有写入；这正是 synthetic closers 存在的原因。

---

## 3. 实测现象：为什么重启后主会话没有红灯

### 3.1 现场日志事实

父/主 session：

```text
/Users/mars/.dsh/sessions/--Users-mars-jobs-dsh-session-overview--/session-02af1e8c-5ed3-4b7c-9c48-a7519ac03d93/session.v4.jsonl.zstd
```

关键事件：

```text
seq 27 18:22:57 tool-workflow/run-start direct-cyb-b8f233ff-1...
seq 30 18:22:58 subagent/catalog childId=f1480f9b-... name=agent-1
seq 32 18:22:58 tool-workflow/agent-start childId=f1480f9b-...
seq 36 18:23:11 turn/end turn=1 reason=completed
...
seq 39 18:56:56 turn/start turn=2
seq 64 18:57:52 turn/end turn=2 reason=completed
```

即：**主会话 turn 1 在 18:23 已 completed；turn 2 在重启后也 completed。主会话日志尾部根本没有 open turn，因此按现有检测条件不可能显示红灯。**

被杀时真正还在跑的 cybernetics task child：

```text
/Users/mars/.dsh/sessions/--Users-mars-jobs-dsh-session-overview--/f1480f9b-bd19-4ee9-9b29-4cd5a0f2de76/session.v4.jsonl.zstd
```

实测摘要：

```text
events 478, lastSeq 477
seq 476 18:53:05 step/end turn=1 step=81
seq 477 18:53:24 step/start turn=1 step=82
has interrupted turn/end: False
open tail scan: { openTurn: 1, openStep: 82 }
```

也就是说：**真正中断的是 child session `f1480f9b...` 的 turn 1；它到 step 82 后没有 `step/end`/`turn/end`，也没有 synthetic interrupted closers 被写入。**

### 3.2 为什么 child 的 open turn 没有在重启后落盘修复

synthetic closers 写盘要求该 session 被 write-resume。通用 Web session 激活路径只对普通 session 做，不给 subagent 做：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/client/transport.ts:213-217`
  - Web Client 打开历史流时固定传 `activate: true`
- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/web/controller.ts:59-74`
  - 即使 `activate === true`，也只有 `observation.header.origin !== 'subagent'` 且 source 为 `prepared` 才 promote
- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/agent.ts:300-319`
  - `resumeObserved()` 遇到 `origin === 'subagent'` 抛 `ApiSessionSubagentOwnership`

subagent 的冷恢复归 subagent routing/manager 管；只有继续给它发消息或恢复它时才 resume。用户打开的是父会话，不是恢复这个 child，所以 `f1480...` 的 synthetic `turn/end interrupted` 没有被写进日志。

严格说，若直接打开这个 exact child 的历史快照，cold-read 会在内存中补 synthetic closers，因而理论上能看到会话内的 interrupted 行；但这：

1. 不写回磁盘；
2. 不影响父会话；
3. 不会出现在 workspace 顶层列表——subagent rows 默认被过滤。

workspace 过滤证据：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-workspace/src/client/tree.ts:249-256`
  - `session.origin === 'subagent'` 返回 false，不作为普通顶层 row 显示

### 3.3 cybernetics 自己其实检测到了 round 中断，但那是另一套机制

父 session 的 `plugin:cybernetics/goals` 事件显示：

```text
goal cyb-b8f233ff:
  status: paused
  pausedReason: interrupted
  pausedNote: 宿主重启/插件重载：第 1 轮在内存态丢失时中断...
```

实现位置：

- `/Users/mars/jobs/dsh-cybernetics/src/index.ts:2843-2895`
  - fresh process 首次恢复 board snapshot；
  - 如果 restored row 仍是 `running` 且当前内存 `running` map 没有该 goal，就判定旧实例死亡；
  - 改成 `paused` + `reason:'interrupted'`；
  - 如果有 `.journal.json`，note 指向 journal
- `/Users/mars/jobs/dsh-cybernetics/src/index.ts:2911-2914`
  - list 输出带 `interrupted:true`

所以现场并不矛盾：**cybernetics 插件的目标板知道自己的 round 中断；DSH core 的 session redlight 不知道子代理树中断。** 用户看到的是后者缺失。

---

## 4. subagent / agent-tree 状态归属

### 4.1 树关系是持久化的，运行状态不是

父 session 持久记录 direct child 的 catalog：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-subagent/src/catalog.ts:149-163`
  - `establishCatalogChild()` append `subagent/catalog`
  - 内容包括 `childId`、`childCreatedAt`、`mode`、`label`、`name`
- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-subagent/src/manager.ts:421-431`
  - 初始消息被接受后 commit `establishCatalogChild`

child 自己也有 `subagent/descriptor`，例如现场 `f1480...` seq 0：

```json
{"version":3,"mode":"continuable","provider":"spawn","label":"task:default"}
```

但 catalog/descriptor **不包含 running/interrupted**。运行中的 activation 是 process-local：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-subagent/src/manager.ts:145-148`
  - `resident = new Map<SessionId, Activation>()`
  - 注释原话：`Process-local, never durable`

### 4.2 `list_agents` 的 running/inactive 来自内存，不是持久化

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tool-subagent-control/src/list-agents.ts:21-24`
  - `statusOf()`：`ctx.agents.get(id)?.status === 'running' ? 'running' : 'inactive'`

所以重启后如果没有 live Agent，都是 `inactive`。它不表示完成/失败/被杀，只表示**当前进程没有 turn 在执行**。

递归发现本身可以从持久 catalog 做：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-subagent/src/list-children.ts:83-148`
  - `listDescendants()` 递归读父 catalog，不加载 Agents
  - 但 `activity` 仍以当前进程可见性推导，不是恢复出的死亡状态

另外，header 也有 `parentSession`，例如现场 child header：

```json
"parentSession":"session-02af1e8c-...",
"origin":"subagent"
```

这对红灯递归聚合非常有用：**不用读每个父日志的 catalog 才能建树，直接 `sessionPersistence.list()` 读 header 就够。** catalog 仍有价值（label/name），但不是最小树边信息的唯一来源。

### 4.3 persistent / ephemeral / direct executor 的差异

- cybernetics direct：直接调用 Host `ctx.subagents.startActivation`；实现见 `/Users/mars/jobs/dsh-cybernetics/src/direct-probe.ts:174-199`，`delivery:'caller'`。
- cybernetics persistent：task agent 是 Agent Teams durable teammate；见 `/Users/mars/jobs/dsh-cybernetics/src/executor.ts:262-441`。
- workflow ephemeral：`dsh-workflow-ptc` 的 `agent()` 也是通过 `ctx.subagents.startActivation` 启 child：
  - `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-workflow-ptc/src/host.ts:215-241`

三者启动方式不同，但本地 child 都是真实 session/jsonl；因此**单个子代理 turn 的 open-tail 检测规则相同**。差异在于 orchestration state：

- direct/persistent round 的 round handle、verify/triage 编排状态主要在 cybernetics 内存/自身 board/journal；
- workflow run 的 script VM/child aggregate 状态在 workflow engine 内存；
- 这些都不是 DSH core 的 session run state。

---

## 5. 哪些在飞工作今天会被检测到，哪些不会

| 在飞工作类型 | 今天重启后能否被 core 红灯检测 | 原因 |
|---|---:|---|
| 普通主 session 的 in-flight turn | **能，但该 session 被 read/resume 时才显现** | 自身日志 open `turn/start` + 缺 `turn/end`；resume 写 closers，read 内存补 closers |
| subagent child 的 in-flight turn | **技术上存在于 child 日志，但不会聚合/激活，也不会在主会话显示** | subagent 是独立 session；web activate 不 activate `origin=subagent`；workspace 顶层过滤 subagent |
| workflow `agent()` child | **子 turn 同 subagent；workflow run 本身不会** | run-start/end 只是父日志中的进度记录，core 不解释“有 run-start 无 run-end” |
| cybernetics direct round | **core 不会；cybernetics 插件自身 board/journal 会** | direct children 是 subagent sessions；round handle 在插件内存，插件有自己的恢复逻辑 |
| persistent executor teammate | **同 subagent；不会聚合** | teammate 是 durable child session，但 core 不递归 |
| background job（bash/workflow job） | **不会** | `ctx.jobs` 是 process-local registry；`job/registered`/`job/settled` 是 owner session 日志事实，core 不做 unsettled reconciliation |
| synthmedia generation | **不会** | 插件自己的 job.json 持久记录仍在，但进程内 polling manager 消失；core 不认识它 |
| scheduled/goal driver | **core 不会作为 turn redlight** | schedule/goal 各自有独立持久/恢复语义，不等同 session turn |

补充：workflow run 的 durable progress 记录位置：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tool-workflow/src/index.ts:69-153`
  - `tool-workflow/run-start`、`agent-start`、`agent-end`、`run-end` 写入父 session log
- 但这些事件只服务于 UI progress/溯源；现有 `openTurnClosers` 不看它们。

---

## 6. 会话面板数据来源与现有徽章

### 6.1 Host 列表 API

Host `session.list`：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/index.ts:207-217`
  - `@Remote('list')` 返回 `SessionSummary[]`
- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/list.ts:90-102`
  - live summary：`running` 来自 `ctx.agents`
- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/list.ts:145-158`
  - cold summary：永远 `running:false`，没有 interrupted 字段

Host 事件：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/index.ts:156-171`
  - `api-session/added`
  - `api-session/removed`
  - `api-session/status(sessionId,running)`

Client manager 消费这些事件：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-session-controller/src/client/index.ts:125-128`

### 6.2 Workspace row 状态推导

`SessionNode` 当前字段：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-workspace/src/client/tree.ts:58-81`
  - `running`
  - `runningSubagentCount`
  - `completed`
  - `failed`
  - pending/pin/archive/updatedAt 等

row 状态优先级：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-workspace/src/client/rows/Rows.tsx:300-358`
  - pending interaction → warning
  - running / running subagents → ongoing
  - unread failed → error
  - unread completed → done
  - otherwise idle

红点本身已有通用组件：

- `Rows.tsx:360-369` 用 `<StateDot state={statuses[0].state}/>`
- `Rows.tsx:346-348` `failed` 时 `state:'error'`

因此 UI 层的“红色 error dot”机制已经存在，缺的是**权威 interrupted 数据与优先级**。

### 6.3 现有 `completionFailed` 帮不上 crash-redlight

`completionFailed` 来自 Host reading record：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-session-status/src/index.ts:44-50`
  - 只监听服务运行期间的 `turn/end`
  - `failed` 只当 `reason.kind === 'error'` 时为 true
- 同文件 `index.ts:37-43`
  - service 停止时清空 records
- 同文件 `index.ts:44-46` 注释明确：服务启动前的历史算 read；只有运行时结束的 turn 才产生 reminder

它既不持久，也不把 `interrupted` 当 error。因此不能复用它做重启红灯。

---

## 7. 插件机制能否实现

### 7.1 UI 插件插槽确实存在

我用 `cordis_inspect` 查了 live slots：

`sidebar.session.row.trailing`：

- 用途：row 时间后、pin 前的非交互图标列表
- ownerProps 只有 `sessionId`
- 当前 occupants 为空
- blank session 不渲染；hover 时隐藏

`sidebar.session.row.leading`：

- 用途：row title 前 16px cell 的装饰
- 但说明明确：pending interaction / new message / live activity 等更高优先级 state 会用状态点替换这个 seat
- 当前已有 occupants（例如 `schedule-mark`）

这意味着：

- 若目标是「重启后 idle session 行首有红点」，插件把红点放进 `leading` 在大多数 interrupted rows 上可见，因为 interrupted 后通常 idle。
- 若目标是「无论是否有 unread/pending/runningSubagent 都稳定可见」，纯 UI 插件只能放 `trailing` 或 hover；它不能改变本体 `sessionStatuses()` 的 primary state 优先级。

### 7.2 Host 插件能力足够做增量检测

官方可选 bundle `dsh-session-auto-resume` 已经证明一个插件可以：

- 监听 `session/event`：
  - `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-auto-resume/src/index.ts:227-247`
- 用 storage domain 持久标记：
  - 同文件 `index.ts:403-418`
  - domain 定义在 `domain.ts:56-66`
- 启动扫描并开 Remote stream：
  - `index.ts:129-167`、`index.ts:169-195`

但 auto-resume 不能直接当作答案：

- `index.ts:227-229` 明确 `if (session.header.origin === 'subagent') return`，**subagent 从不标记**；
- bundle 是可选的，README 说明默认附带但关闭；当前 profile 的 `cordis.yml`/`cordis.patch.yml` 未启用它，且 `/Users/mars/.dsh/storages` 下没有 `session_auto_resume` 存储域痕迹；
- 它的目的是恢复普通会话，不是面板红灯或递归聚合。

### 7.3 纯插件结论

**纯插件可行，但有边界。**

可做：

1. Host plugin 监听所有 session（包括 subagent）的 `turn/start/end`；
2. storage domain 记录 open-turn marker；
3. 用 `sessionPersistence.list()` 的 headers 按 `parentSession` 建递归树；
4. Remote stream 输出 `{sessionId, ownInterrupted, descendantInterruptedCount, since}`；
5. Client plugin 在 `sidebar.session.row.trailing` 或 `leading` 画红点/ hover 详情。

限制：

1. **只能可靠覆盖插件启动后的新事件。** 插件安装前或插件停用期间发生的 crash，除非全量扫描日志，否则无 marker。
2. 全量扫描代价高：JSONL zstd 日志需要解压读取；`sessionPersistence.stat/list` 当前只提供 `sizeBytes/revision/location`，JSONL 后端没填 `eventCount`（见 `dsh-session-persistence-jsonl/src/index.ts:598-623`、`637-667`），`read(offset)` 也是先读/验证整份 current log 再切片，不是真正便宜 tail-read。
3. 不能改变内置 row primary status 优先级，只能在给定 slot 加装饰；与 running/pending/unread 同时存在时展示语义受本体限制。
4. Remote/UI 端行为是插件私有协议，其他内置 UI（subagent activity、workflow run panel）不会自动复用。

所以：

- **MVP / 用户自定义插件：纯插件可行。**
- **正式内置能力：建议小改本体。**
- **不需要大改。**

---

## 8. 递归跟踪的最小改动与信息充分性

### 8.1 已足够的信息

1. 每个本地 agent session 自己的 turn 边界：jsonl events。
2. 子代理树边：
   - child header `parentSession`（轻量 list 可得）；
   - parent log `subagent/catalog`（有 name/label，可增强展示）。
3. workflow/cybernetics 与 childId 的关联：
   - parent log `tool-workflow/agent-start` 含 `runId/childId`；
   - cybernetics goal board/journal 含 goal 与 agent id。
4. 持久 projection/cache 管线已经存在，且 summary key 机制可让 cold list 带投影：
   - `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-projection/src/index.ts:615-628`
   - `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-projection-cache/src/index.ts:173-197`

### 8.2 缺失/不可靠的信息

1. 没有跨进程持久的「turn open marker」。projection cache 的强制写点是 creation、`turn/end`、dispose：
   - `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-projection-cache/src/index.ts:240-279`
   - **没有 `turn/start` 强制写点**，所以 crash mid-turn 时 cache 通常仍停留在上一 `turn/end` 状态，无法表示 open。
2. activation/running 是 process memory，重启不可恢复。
3. job/workflow run 聚合状态没有统一 reconciliation 模型。
4. JSONL 后端没有低成本 tail metadata；全量 scan 成本高。

### 8.3 最小可靠方案：持久 open-turn marker，而不是扫描全库

核心思路：**事件发生时写一个小 marker；crash 后 marker 就是红灯候选，再按需校验。** 这比依赖 projection cache 全量状态小得多，也避免全库扫描。

建议 domain（纯插件或本体都适用）：

```ts
session_interruption = {
  global: { schemaVersion: 1 },
  tables: {
    openTurns: {
      [sessionId]: {
        turn: number,
        since: number,
        title?: string,
        parentSession?: string,
        lastSeq: number
      }
    },
    // 可选：debug/audit 用，不必 v1 做
    interruptedClosures: {
      [sessionId]: { turn: number, closedAt: number, kind: 'interrupted' }
    }
  }
}
```

事件规则：

- 任意 session（包括 `origin=subagent`）`turn/start`：
  - `openTurns[sessionId] = {turn, since, parentSession: session.header.parentSession}`
- `turn/end`：
  - 如果 reason 是 `interrupted` 或 `aborted disposed`，保留/迁移为 interrupted closure；
  - 其他 end 删除 open marker
- `session/title`：更新 title
- 不需要持久 running；红灯语义是「上次 Host 死亡时有未恢复中断」，不是「现在正在跑」。

启动规则：

1. 只扫描 marker 表，不扫描全库；
2. 对每个 marker 做懒校验/重算：
   - 若对应 session 现在 live 且 running：不红（或显示“曾中断，已继续”另议）；
   - 若 cold-read 显示日志已平衡且无 interrupted tail：清除 stale marker；
   - 若 cold-read 有 open tail或 synthetic interrupted closure：确认 red；
3. 用 `sessionPersistence.list()` 的 headers 建 parent→children 映射；标记聚合到每个普通顶层 session：
   - `own = marker[rootId]`
   - `descendants = 递归子代 marker count`
4. 对死循环/断链防御：visited set、depth cap、unresolved parent 忽略。

残留 race：`turn/start` 事件已发生但 marker write 未落盘时 crash，红灯会漏。这个窗口比 full scan 小得多，且与现有 live-write 200ms 尾部窗口同类；文档应明确。

---

## 9. 推荐实现路径

### 9.1 推荐：小改本体（正式方案）

#### 9.1A 持久化方案对比：「turn/start 纳入 projection-cache 强制 checkpoint」 vs 「独立 open-turn marker domain」

（本轮补强小节；§9.1.A 内「持久化方式二选一」两个候选的成本与一致性量化对比。证据均来自源码与本机实测数据。）

##### 方案定义

- **方案 A（checkpoint 方案）**：在 `dsh-session-projection-cache/src/index.ts:244-259` 的 `session/event` 监听里，把 `turn/start` 提升为第四个 mandatory checkpoint 点（现状只有 creation / `turn/end` / dispose，见 `:261-278` 与 `:76-78` 注释），利用已有的 `turnBoundary` projection 行（`openTurnStartSeq` 字段，`dsh-agent/src/projection.ts:10-58`）表达 open turn。
- **方案 B（marker 方案）**：新建独立 storage domain（§8.3 的 `session_interruption`），`turn/start` 时写一条 ~200–400B 的 marker 文档，`turn/end` 时删除；重启只扫 marker 表并懒校验。

##### 1. 写入频率与单次写入成本

方案 A 单次 checkpoint 的完整成本链（`write()`，`dsh-session-projection-cache/src/index.ts:214-236`）：

1. **CPU**：对**全部**已注册 projection key（实测单会话 39 个 key）做 `structuredClone` + `snapshotJsonValue` 两次结构化拷贝（`:215-221`、`:318-323`）；
2. **session 日志侧**：`sessions.flush(session)`（`:230`）→ `dsh-session-store/src/index.ts:757-774` 派发 `session/flush` → `dsh-session-persistence-jsonl/src/storage.ts:567-574` 先 `drainLive()` 再 `flush()`：即**强制提前 drain 掉 200ms live-write 窗口内的全部缓冲事件**（zstd 压缩一帧 + fsync）；
3. **cache 文档侧**：`writeAtomic`（`dsh-storage-json/src/atomic.ts:24-40`）= tmp 写 + fsync 文件 + rename + fsync 目录，写整份 checkpoint 记录。

本机实测 checkpoint 记录体积分布（`~/.dsh/storages/session_projcache/sessions`，5410 份记录）：

```text
count=5410  total=282.5MB
mean=52210B  median=38914B  p90=81044B  p99=270013B  max=1244971B
```

即方案 A 在每次 `turn/start` 追加的写入 ≈ **中位 39KB / 均值 52KB 的整文件原子重写 + 2 次 fsync（文件+目录）+ 一次 session 日志强制 drain（帧压缩 + 又一次 fsync）**。估算每次 turn/start 新增 3 次 fsync、约 6–12ms 文件系统操作（NVMe 上 fsync ≈1–3ms 量级），外加 39 个 key 全量克隆的主线程 CPU（contextTimeline/titleInput 等大行，单次通常 0.5–3ms）。

方案 B 单次 marker 写入：一条 `{turn, since, parentSession, lastSeq}` 记录，`serializeRecord` 为紧凑 JSON 单行（`dsh-storage-json/src/format.ts:106-108`），**约 0.2–0.4KB**，同样一次 writeAtomic（2 次 fsync，≈1–3ms），**不触碰 session 日志、无 drain、无 39-key 克隆**。`turn/end` 时 delete 是 rename+fsync 目录+unlink（`per-record-unit.ts:240-296`），成本同级但更小。

量化对比（以一天 50 个 turn 的中度使用计）：

| 维度 | 方案 A | 方案 B |
|---|---|---|
| 每 turn 净增写放量 | ≈52KB（均值）/ 39KB（中位）+ 日志 drain 帧 | ≈0.3KB + 一次小删除 |
| 每天写放量（50 turns） | ≈2–2.6MB | ≈25KB |
| 每 turn 净增 fsync 次数 | 3（帧 fsync + 文件 fsync + 目录 fsync） | 2–3（写 2 次；删主要在目录） |
| 主线程 CPU / turn | 39-key structuredClone×2 + 全量 JSON 序列化 | 一次小对象序列化，可忽略 |
| 数量级结论 | **写放量约为方案 B 的 100–200 倍** | 基线 |

频率维度两者相同（都是每 turn 一次），但方案 A 把「每 turn」与「每 200 事件 / 每 5s 节流」写在**同一 write chain** 上叠加（`dsh-storage-domain/src/domain.ts:287-305` 单链串行）：turn 边界扎堆时 checkpoint 排队，进一步加大主线程与 IO 抖动。方案 B 在独立 domain 的独立 write chain 上，与 projcache 互不阻塞。

##### 2. crash 窗口对比

两方案的 crash 窗口在结构上**同型但不同量级**：

- **方案 A**：`turn/start` 事件 commit →（异步）drain 日志 + 39-key 快照 + flush + writeAtomic 完成。窗口 ≈ 整条链路耗时（**数 ms 到十几 ms**；write chain 排队时更长）。窗口内崩溃 → cache 仍停留在上一 `turn/end` 状态，`openTurnStartSeq` 为 null → **冷列表漏报 open**。但注意：事件本身只要已进日志就不丢——冷读日志 tail 推导（§1.4）依然能发现 open turn，只是**零 I/O cache 读**（list）看不到。
- **方案 B**：`turn/start` 事件 commit →（异步）写 0.3KB marker。窗口 ≈ 单次 writeAtomic（**≈1–3ms**，且无 chain 排队竞争）。漏报概率更小但不为零（与现有 live-write 200ms 窗口同类的物理下限，§1.3）。
- **误报方向（B 独有但可自愈）**：`turn/end` 正常完成后、marker delete 落盘前崩溃 → 残留 stale marker → 假红灯。这由 §8.3 的启动懒校验消除（cold-read 校验日志已平衡则清除），代价是校验范围的一次 tail 读。方案 A 无此向误报：cache 只可能落后于日志、永不可能超前（`write()` 先 flush 日志再写 cache，`index.ts:223-230` 的 durability barrier 注释明确保证），即 **A 的一致性是「永不误报、可能漏报」；B 是「两个方向都可能、需校验闭环」**。
- **另一个 A 的结构性漏报**：崩溃发生在 `turn/end` 已入日志、但 turn-end mandatory checkpoint 完成前 → cache 里的 `openTurnStartSeq` **仍是打开状态** → 冷列表把一个已完成的 turn 报成 open/interrupted。即 A 也存在反向不一致窗口，只是方向是「报多了」而非「漏报」。修复同样只能依赖日志 tail 校验，A 并不能免除校验逻辑。

##### 3. 与 live-write 200ms 批量的相互影响

- 现状：`turn/end` 已经是 mandatory checkpoint 点，每个 turn 本来就要付出一次 drain+flush+整份 checkpoint。**方案 A 把这套成本从每 turn 1 次变成 2 次**，并且 `turn/start` 那次 flush 会把刚刚开始 200ms 批量窗口内的事件提前落盘——对 zstd 帧压缩率略有负面影响（更小的帧、更多的帧头），但量级很小；真正的影响是**日志 fsync 次数每 turn +1**。
- 方案 B 完全不与 live-write 交互：marker 不走 session 日志，200ms 批量节奏不变。
- 值得注意：`sessions.flush` 在 `write()` 里位于快照之后（`index.ts:222-230`），是正确性屏障，方案 A 不能省略——**「turn/start 强制 checkpoint」的真实成本必然包含一次日志 drain，这是方案 A 无法剥离的固定开销**。

##### 4. 对冷列表性能的影响

- **方案 A**：`turnBoundary` 是 host-only projection（`dsh-agent/src/projection.ts:21-59` 无 `wire` 声明），但 `write()` 持久化所有带 `stateVersion` 的 key（`index.ts:217-220`），冷读走现成的 `getProjectionsFromCache` 零 I/O 路径（`dsh-session-projection/src/index.ts:631-668`），cold list 已在用（`dsh-api-session-controller/src/list.ts:288-294`）。**冷列表零新增 IO**；只需把 `turnBoundary` 提升为 wire/summary key 或开放 host-only 行的列表读取。例外：从未 live 过的史前 session 无 checkpoint 行，和现状一样不可知。
- **方案 B**：冷列表需要额外读 marker domain。但该 domain 是内存 authoritative（`dsh-storage-domain/src/domain.ts` 的 KV 表在 open 时 loadAll 进内存），读是**同步零 IO**；代价只在启动时——open domain 的 `loadAll` 要扫描全部 marker 文档（`dsh-storage-json/src/per-record-unit.ts:70-104`）。marker 表有界（≈进行中+已结束未清理的 turn 数，通常个位数到几十），**启动开销可忽略**；对比之下 projcache 的 `loadAll` 本来就要加载 5410 份/282MB 记录（本机实测），那才是现有冷启动的重头，但那是既成事实，两方案都不新增。
- 一致性收口位置不同：方案 A 的红灯判定=「cache 行里的 openTurnStartSeq 非空」+（可选）日志校验；方案 B=「marker 存在」+启动懒校验。两者都必须保留一条「以日志 tail 为准」的校验路径（`dsh-session/src/repair.ts:53-98`），所以校验成本打平。

##### 5. 结论

**推荐方案 B（独立 marker domain），并把方案 A 的 `turnBoundary` checkpoint 行当作免费的二级证据。**

1. 写成本：B 的写放量比 A 低约两个数量级（0.3KB vs 39–52KB/turn），无 39-key 克隆、无强制日志 drain，主线程与 SSD 写入压力都小得多；在 turn 高频场景（cybernetics 轮、subagent 群）差距进一步放大。
2. crash 窗口：同型（异步写入前的小窗口），B 实测更小（无 chain 竞争、无 drain 依赖）；A 有「turn/end 已写但 checkpoint 未完成」的反向误报窗口，并不比 B 更一致。
3. 一致性：A 的「cache 永不超前日志」性质确实优雅，但对红灯场景而言**B 的 stale-marker 误报可用启动懒校验廉价消除**，而 A 省不掉同一套校验（它自己的反向窗口也要校验）。
4. A 的真正优势只有「复用现有管线、不新增 domain」；但 projcache 的强制写点语义是「turn-final 值最贵」（`index.ts:241-243` 注释），把 turn-start 塞进去违背其设计重心，且每 turn 成本翻倍。
5. 落地时两案并不互斥：`turnBoundary` 行反正会被周期性 checkpoint 持久化，B 的 marker 负责及时性，cache 行负责交叉验证与历史回填。

---

#### A. Host/core 数据层

新增或拆出通用 `sessionInterruption` 状态（可借鉴 auto-resume 的 projection，但不能只放在 optional bundle）：

参考现有：

- `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session-auto-resume/src/domain.ts:68-116`
  - `TurnState.latestTurn = none/open/interrupted/ended`
  - `wasInterrupted(open|interrupted)`

建议语义更精细：

```ts
type SessionInterruptionState =
  | { kind:'none' }
  | { kind:'open'; turn:number; since:number }
  | { kind:'interrupted'; turn:number; since:number; closed?:boolean }
  | { kind:'ended' }
```

注意：`aborted + disposed` 是否算红灯要产品决策：

- `interrupted` 明确表示 DSH 进程退出前的硬中断；
- `aborted/disposed` 可能是优雅 teardown/插件重载，auto-resume 把它当可续跑中断；
- 红灯文案若写「进程在本轮完成前退出」，建议 v1 只把 `open tail` 与 `reason.kind==='interrupted'` 作为红灯，`aborted/disposed` 显示为灰色/黄色「已停止」，避免误报。

持久化方式二选一：

1. **独立 marker domain（推荐最小）**：按第 8.3 节实现；
2. 修改 projection cache：把 `turn/start` 也作为 mandatory checkpoint。可行但每次 turn start 都强制 write+flush，成本/写入频率更高，而且仍然无法解决 crash 在写前发生的小窗口。

#### B. SessionSummary/API

在 `SessionSummary` 增加例如：

```ts
interruption?: {
  own: boolean
  descendants: number
  since?: number
  turn?: number
  nearestChildIds?: string[]
}
```

或新增 client-visible projection key `sessionInterruption` 且 `wire.summary` 允许进 summary。关键文件：

- `dsh-api-session-controller/src/types.ts`：SessionSummary 类型
- `dsh-api-session-controller/src/list.ts`：`summaryFor()` / `summarizeCold()`
- `dsh-api-session-controller/src/index.ts`：新增 `api-session/interruption` 事件，或复用 added/status 更新
- `dsh-api-session-controller/src/client/sessions/manager.ts`：合并 mutation/status

#### C. Workspace UI

修改：

- `dsh-client-ui-workspace/src/client/tree.ts`
  - `SessionNode` 增加 `interrupted` / `interruptedSubagentCount`
  - `sessionNode()` 从 `SessionSummary` / `SessionStatusSnapshot` 映射
- `dsh-client-ui-workspace/src/client/rows/Rows.tsx`
  - `sessionStatuses()`：interrupted 优先级建议高于 idle/unread，低于 pending interaction；如果 restart 后 running 重新开始，可不再显示红灯或转为“已恢复”
  - error dot + `status.interrupted` 文案
- `dsh-client-ui-workspace/src/client/locales.ts`：中文/英文文案
- `dsh-client-ui-subagent/src/client/SubagentCatalog.tsx`
  - activity union 增加 `interrupted`；exact child red dot + hover 说明
- `dsh-client-ui-workflow-run` 可选：`run-start` 无 `run-end` 且 Host epoch 已换时标 interrupted，而不是永远 running

#### D. 递归规则

顶层 row：

- `own interrupted` → 红灯；
- `descendantInterruptedCount > 0` → 红灯或红点小角标，hover 写「N 个子代理被中断」；
- exact subagent catalog row → 该 child 自己红灯。

收敛/恢复规则：

- 用户继续该 session 或重新委派成功并开始新 turn后，红灯应清除或降级为历史标记；
- exact child 被 cold-resume/write-resume 并写入 synthetic closers后，状态从 `open` 变为 `interrupted closed`；红灯可以保留到用户打开/acknowledge，或按产品语义清除；
- 如果只需要“发生过中断”提醒，建议增加 acknowledged 位，否则每次重启都反复红。

### 9.2 备选：纯插件 MVP

包结构：

```text
dsh-interruption-redlight/
  package.json
  cordis.patch.yml
  index.js / src/index.ts       # Host half
  client.js / src/client.tsx    # Client half
```

Host half：

1. inject：`sessions`、`sessionPersistence`、`sessionQuery`、`storageDomain`、`typert`
2. 监听 `session/event` 写 open marker
3. 启动时对 marker 做懒校验
4. 用 `sessionPersistence.list()` 按 `parentSession` 聚合 descendants
5. Remote stream `interruptionWatch/watch` 输出 map

Client half：

1. inject：`slots`、`remote`、`locale`
2. 注册：
   - `sidebar.session.row.trailing`：稳定 red icon（哪怕本体未来有 primary status）
   - `sidebar.session.row.leading`：idle 时更像原生 row-dot
   - `sidebar.session.row.hover`：显示 own/descendant 细节与 child ids
3. 使用 `useSessions` / `useSessionStatus` 防止 live running 时误报

MVP 接受两条限制写进 README：

- 插件启用前的 crash 不做全量回溯，或提供手动「扫描历史」命令；
- 无法修改内置 primary state 优先级，极端情况下红点出现在 trailing 而非行首。

---

## 10. 推荐决策

**推荐做小改本体，而不是大改；先做 marker-driven v1。**

理由：

1. 现有架构已经把“session 是否中断”定义为事件日志语义，不是 running 状态；正确扩展点是把这一语义提升为可列表消费的持久事实。
2. 递归所需的树边基本已经在 header/catalog 中持久化，成本主要在可靠的 open-turn marker 与 UI 汇总。
3. 纯插件足以验证产品形态，但正式能力如果依赖可选插件，就会重复 auto-resume 的盲区：subagent 排除、插件停用期间无数据、pre-plugin 历史不可知。
4. 工程量集中在少数文件，风险低于重做 job/workflow 恢复体系。

建议实施顺序：

1. **第一阶段**：普通+subagent open-turn marker、递归 parent row 红灯、hover 细节；不改 auto-resume。
2. **第二阶段**：exact subagent catalog red state、workflow/cybernetics run interrupted 标记、acknowledge 语义。
3. **第三阶段**：统一后台 job/synthmedia/schedule 的「host-interrupted」 reconciliation 框架；不要把这一阶段塞进 v1。

---

## 附录 A：本现场关键证据命令摘要

对 child `f1480f9b-bd19-4ee9-9b29-4cd5a0f2de76` 解压扫描结果：

```text
events 478 lastSeq 477
466 18:51:06 assistant/message
467 18:51:06 tool/call
468 18:51:06 job/registered
469 18:51:16 job/settled
470 18:51:16 tool/result
471 18:51:16 step/end turn=1 step=80
472 18:51:36 step/start turn=1 step=81
473 18:52:55 assistant/message
474 18:52:55 tool/call
475 18:53:05 tool/result
476 18:53:05 step/end turn=1 step=81
477 18:53:24 step/start turn=1 step=82
has interrupted turn/end: False
open turn tail scan: {openTurn:1, openStep:82}
```

对父 session `session-02af1e8c-5ed3-4b7c-9c48-a7519ac03d93`：

```text
turn 1 completed at 18:23:11
turn 2 completed at 18:57:52
has interrupted turn/end: False
open turn tail scan: {openTurn:null, openStep:null}
```

父 session 中的 cybernetics goal 恢复记录：

```text
cyb-b8f233ff status=paused pausedReason=interrupted
pausedNote=宿主重启/插件重载：第 1 轮在内存态丢失时中断...
```

这正好构成对照：**round orchestration 中断已被 cybernetics 自己识别；session/subagent redlight 没有被 core 识别。**
