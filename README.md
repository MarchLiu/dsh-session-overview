# dsh-session-overview

DSH（DeepSeek Harness）Web 端插件「会话状态总览 / Session overview」：在左侧全局入口打开会话仪表盘页，集中查看本机会话的状态、工作区与更新时间。

## 功能

- **左侧全局入口**：侧边栏新增「会话总览」图标，主区域打开仪表盘页（`main` slot）。
- **分类勾选过滤**（收在「显示选项」下拉中，默认只勾选「已完成未读」）：
  - 已完成未读（默认选中）
  - 未完成（正在执行）
  - 已完成已读（未归档）
  - 已完成已归档
  - 显示子代理会话（默认不选中；子代理通过 `origin === 'subagent'` 识别，默认完全隐藏）
- **排序**：已完成未读 → 正在执行 → 已完成已读（未归档）→ 已完成已读（已归档），组内按最后更新时间从新到旧。
- **分页渲染**：初始渲染前 100 行，「显示更多」每次追加 200 行，避免一次渲染几千行。
- **状态与高亮**：运行中 / 已完成未读 / 已完成出错 / 空闲；「已完成未读」有加粗标题与圆点；已归档行半透明并带「已归档」标签；显示子代理时带上「子代理」标签。
- **点击行跳转**到对应会话；页面打开时刷新会话列表，相对时间每分钟自动刷新。
- **创建时间列**：当前显示 `-`。线上会话列表契约（`SessionSummary` / `SessionListEntry`）尚未投影 `createdAt`；代码已做运行时探测，未来宿主补齐字段会自动显示。

数据全部来自 DSH 本机会话存储与宿主 API（`useSessions`、`useSessionStatus`、`useWorkspaces` 及阅读状态表），不额外持久化任何数据。

## 结构

```
client.js          客户端插件（纯 React.createElement，无构建步骤）——页面与侧栏入口
index.js           Host 侧入口（空实现）
cordis.patch.yml   Cordis bundle patch，声明插件 id 与名称
package.json       插件包元数据与 dsh.dsh 字段（注入列表）
locale/zh.json     插件市场元信息（中文）
locale/en.json     插件市场元信息（英文）
docs/DETAIL.md     插件详情页说明
icon.svg           入口图标
```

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

> 当前的安装方式：web profile 以 `link:/Users/mars/jobs/dsh-session-overview` 链接本仓库（包名 `@mars.liu/dsh-session-overview`）。修改 `client.js` 后刷新浏览器页面即可生效（若运行着 `pnpm run dev:web` 则可免刷新）。

## 开发提示

- `client.js` 是单文件 ESM，无 JSX；改完可用 `node --check`（拷成 `.mjs`）校验语法。
- 所有文案在 `client.js` 顶部的 `zh` / `en` 字典里同步维护。
- 插件注入：

```json
"inject": [
  "@deepseek-ai/dsh-api-session-controller",
  "@deepseek-ai/dsh-api-workspace-controller",
  "@deepseek-ai/dsh-client-locale",
  "@deepseek-ai/dsh-client-ui-layout",
  "@deepseek-ai/dsh-client-ui-session-status",
  "@deepseek-ai/dsh-client-ui-sidebar",
  "@deepseek-ai/dsh-client-ui-workspace"
]
```

## 已知限制

- 创建时间暂无数据源（见上）。
- 过滤/排序选项为页面内临时状态，刷新后回到默认（仅已完成未读）。
