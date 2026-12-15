window.__ModuleLoader__.load({
  id: '@dsh-local/view-33394e6f-ede6-4965-a369-7c08158d4cfe',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'sessionDashboard';
    const PANEL_ID = '@dsh-local/view-33394e6f-ede6-4965-a369-7c08158d4cfe:sessions';

    const zh = {
      panel: '会话总览',
      title: '会话状态总览',
      intro: '所有未归档会话一览，实时反映本机会话状态。',
      empty: '暂无会话',
      loading: '正在加载会话…',
      count: '{n} 个会话',
      unreadCount: '{n} 个已完成未读',
      filterUnread: '已完成未读',
      filterRunning: '未完成',
      filterRead: '已完成已读',
      filterArchived: '已完成已归档',
      filterOptions: '显示选项',
      filterSubagents: '显示子代理会话',
      subagentTag: '子代理',
      showMore: '显示更多（剩余 {n} 行）',
      emptyNoCategory: '请至少勾选一个类别',
      archivedTag: '已归档',
      colTitle: '会话',
      colWorkspace: '工作区',
      colStatus: '状态',
      colCreated: '创建时间',
      colUpdated: '最后更新',
      noWorkspace: '未分组',
      statusRunning: '运行中',
      statusIdle: '空闲',
      statusUnread: '已完成 · 未读',
      statusFailed: '已完成 · 出错',
      open: '打开会话',
      justNow: '刚刚',
      minutesAgo: '{n} 分钟前',
      hoursAgo: '{n} 小时前',
      daysAgo: '{n} 天前',
    };

    const en = {
      panel: 'Sessions',
      title: 'Session overview',
      intro: 'Every unarchived session at a glance, live from the local session store.',
      empty: 'No sessions',
      loading: 'Loading sessions…',
      count: '{n} sessions',
      unreadCount: '{n} completed unread',
      filterUnread: 'Completed unread',
      filterRunning: 'In progress',
      filterRead: 'Completed read',
      filterArchived: 'Archived',
      filterOptions: 'Display options',
      filterSubagents: 'Show subagent sessions',
      subagentTag: 'Subagent',
      showMore: 'Show more ({n} remaining)',
      emptyNoCategory: 'Select at least one category',
      archivedTag: 'Archived',
      colTitle: 'Session',
      colWorkspace: 'Workspace',
      colStatus: 'Status',
      colCreated: 'Created',
      colUpdated: 'Last updated',
      noWorkspace: 'Ungrouped',
      statusRunning: 'Running',
      statusIdle: 'Idle',
      statusUnread: 'Completed · unread',
      statusFailed: 'Completed · failed',
      open: 'Open session',
      justNow: 'just now',
      minutesAgo: '{n} min ago',
      hoursAgo: '{n} h ago',
      daysAgo: '{n} d ago',
    };

    function format(template, params) {
      return String(template).replace(/\{(\w+)\}/g, (_, key) =>
        params[key] === undefined ? '' : String(params[key]));
    }

    function relativeTime(timestamp, now, t) {
      const delta = Math.max(0, now - timestamp);
      const minute = 60000;
      if (delta < minute) return t('justNow');
      if (delta < 60 * minute) return format(t('minutesAgo'), { n: Math.floor(delta / minute) });
      const hour = 60 * minute;
      if (delta < 24 * hour) return format(t('hoursAgo'), { n: Math.floor(delta / hour) });
      return format(t('daysAgo'), { n: Math.floor(delta / (24 * hour)) });
    }

    const CSS = `
.sd-page{box-sizing:border-box;height:100%;display:flex;flex-direction:column;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary)}
.sd-head{padding:24px 28px 0;flex:none}
.sd-head h1{margin:0;font-size:20px;font-weight:600;line-height:28px}
.sd-head p{margin:4px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12.5px;line-height:18px}
.sd-summary{flex:none;padding:16px 28px 8px;display:flex;gap:16px;align-items:center;color:var(--dsw-alias-label-secondary);font-size:13px}
.sd-summary [data-tone=unread]{color:var(--dsw-alias-state-business-primary);font-weight:500}
.sd-filterbar{position:relative;flex:none;padding:0 28px 8px;display:flex;align-items:center}
.sd-filterbtn{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;cursor:pointer}
@media (hover:hover){.sd-filterbtn:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.sd-filterbtn:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.sd-caret{font-size:10px;line-height:1;color:var(--dsw-alias-label-tertiary)}
.sd-filtermenu{position:absolute;top:100%;left:28px;z-index:20;margin-top:4px;min-width:220px;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;background:var(--dsw-alias-bg-elevated);box-shadow:0 8px 24px rgba(0,0,0,.14);display:flex;flex-direction:column;gap:4px}
.sd-filtermenu .sd-toggle{padding:4px 2px}
.sd-filterseq{height:.5px;margin:4px 0;background:var(--dsw-alias-border-l3)}
.sd-toggle{display:inline-flex;align-items:center;gap:6px;cursor:pointer;user-select:none;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:18px}
.sd-toggle input{width:14px;height:14px;margin:0;accent-color:var(--dsw-alias-state-business-primary);cursor:pointer}
.sd-scroll{flex:1;min-height:0;overflow-y:auto;padding:0 28px 28px}
.sd-table{width:100%;border-collapse:collapse}
.sd-table th{text-align:left;color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:500;line-height:18px;padding:8px 10px;border-bottom:.5px solid var(--dsw-alias-border-l3)}
.sd-table td{padding:10px;border-bottom:.5px solid var(--dsw-alias-border-l2);font-size:13px;line-height:20px;vertical-align:middle}
.sd-row{cursor:pointer}
@media (hover:hover){.sd-row:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.sd-row:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.sd-row[data-unread=true] .sd-title{font-weight:600}
.sd-row[data-unread=true] .sd-title-cell::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-business-primary);margin-right:8px;vertical-align:1px}
.sd-row[data-archived=true]{opacity:.55}
.sd-title{color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.sd-archived-tag{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-weight:400;vertical-align:1px}
.sd-subagent-tag{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-weight:400;vertical-align:1px}
.sd-ws{color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;font-size:12.5px}
.sd-time{color:var(--dsw-alias-label-tertiary);white-space:nowrap;font-variant-numeric:tabular-nums}
.sd-status{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
.sd-dot{width:8px;height:8px;border-radius:50%;flex:none}
.sd-dot[data-state=running]{background:var(--dsw-alias-state-success-primary)}
.sd-dot[data-state=unread]{background:var(--dsw-alias-state-business-primary)}
.sd-dot[data-state=failed]{background:var(--dsw-alias-state-error-primary)}
.sd-dot[data-state=idle]{background:var(--dsw-alias-border-l1)}
.sd-status[data-state=unread]{color:var(--dsw-alias-state-business-primary);font-weight:500}
.sd-status[data-state=failed]{color:var(--dsw-alias-state-error-primary)}
.sd-empty{padding:64px 0;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px}
.sd-more{display:block;margin:16px auto 0;padding:6px 18px;border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;cursor:pointer}
@media (hover:hover){.sd-more:hover{background:var(--dsw-alias-interactive-bg-hover)}}
`;

    /** Sidebar row icon: a small dashboard/table glyph. */
    function SessionsPanelIcon({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true,
      },
        h('rect', { x: 2.5, y: 3, width: 15, height: 14, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', { d: 'M2.5 7.5h15M8 7.5V17', stroke: 'currentColor', strokeWidth: 1.4 }),
      );
    }

    function statusOf(running, status, t) {
      if (running) return { state: 'running', label: t('statusRunning') };
      if (status !== undefined && status.completionUnread) {
        return status.completionFailed
          ? { state: 'failed', label: t('statusFailed') }
          : { state: 'unread', label: t('statusUnread') };
      }
      if (status !== undefined && status.completionFailed) {
        return { state: 'failed', label: t('statusFailed') };
      }
      return { state: 'idle', label: t('statusIdle') };
    }

    /**
     * Sort group key, applied in ascending order:
     *   0 — completed unread (completionUnread and not running), regardless of archived state;
     *   1 — currently running;
     *   2 — completed-read / idle rows that are NOT archived (includes completed-failed
     *       rows whose completionUnread is false);
     *   3 — completed-read / idle rows that ARE archived.
     * Rows within one group sort by updatedAt, newest first. Unarchived groups as a
     * whole precede the archived group; archived rows never interleave with live ones.
     */
    function groupOf(row) {
      const unread = !row.running && row.status !== undefined && row.status.completionUnread === true;
      if (unread) return 0;
      if (row.running) return 1;
      return row.archived ? 3 : 2;
    }

    /**
     * Filter category key. Unlike the sort grouping, archived rows ALWAYS land in
     * the 'archived' category — an archived-unread session is not part of
     * 'unread', so unchecking 'archived' hides it even when 'unread' is checked.
     *   unread   — completed unread (completionUnread, not running, not archived);
     *   running  — currently running sessions;
     *   read     — completed read/idle (or failed-but-read), not archived;
     *   archived — every archived session, read or unread.
     */
    function categoryOf(row) {
      if (row.archived) return 'archived';
      if (row.running) return 'running';
      if (row.status !== undefined && row.status.completionUnread === true) return 'unread';
      return 'read';
    }

    const INITIAL_ROWS = 100;
    const ROWS_PER_PAGE = 200;

    function SessionsPage(props) {
      const t = props.t;
      // Framework-provided root standard hooks: the sessions list, the unified
      // session status table, and this panel's own injected workspace hook.
      const list = props.useSessions((state) => state);
      const statuses = props.useSessionStatus((table) => table);
      const workspaces = props.useWorkspaces((state) => state);
      const [now, setNow] = React.useState(() => Date.now());
      // Session-only filter state: which categories of sessions are listed.
      // Deliberately not persisted — a transient inspection filter, not a user
      // setting. Default: only completed-unread sessions are shown.
      const [filters, setFilters] = React.useState({
        unread: true,
        running: false,
        read: false,
        archived: false,
      });
      // Subagent sessions are hidden by default so the board only lists main
      // (user-facing) sessions. The dropdown exposes a toggle to include them.
      const [showSubagents, setShowSubagents] = React.useState(false);
      const [filterOpen, setFilterOpen] = React.useState(false);
      const filterRef = React.useRef(null);
      // Incremental rendering: long lists (archived/read can reach thousands) are
      // first rendered up to this many rows; a "show more" button appends more.
      const [renderCount, setRenderCount] = React.useState(INITIAL_ROWS);

      const toggleFilter = (key) => {
        setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
        setRenderCount(INITIAL_ROWS);
      };
      const toggleSubagents = () => {
        setShowSubagents((prev) => !prev);
        setRenderCount(INITIAL_ROWS);
      };

      // Refresh the Host session list when this page mounts (opening the panel
      // remounts it) and tick the relative timestamps once a minute.
      React.useEffect(() => {
        if (typeof props.refresh === 'function') {
          props.refresh().catch(() => {});
        }
        const timer = setInterval(() => setNow(Date.now()), 60000);
        return () => clearInterval(timer);
      }, []);

      // Close the display-options dropdown on outside click or Escape.
      React.useEffect(() => {
        if (!filterOpen) return undefined;
        const onDown = (event) => {
          if (filterRef.current && !filterRef.current.contains(event.target)) setFilterOpen(false);
        };
        const onKey = (event) => {
          if (event.key === 'Escape') setFilterOpen(false);
        };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
          document.removeEventListener('mousedown', onDown);
          document.removeEventListener('keydown', onKey);
        };
      }, [filterOpen]);

      const rows = React.useMemo(() => {
        const archived = new Set(workspaces.archivedSessionIds || []);
        const byWorkspace = new Map();
        for (const ws of workspaces.items || []) {
          for (const id of ws.sessionIds || []) byWorkspace.set(id, ws);
        }
        const items = [];
        for (const id of list.ids || []) {
          const row = list.byId[id];
          if (row === undefined) continue;
          // Blank placeholders are unsent drafts, not sessions worth dashboarding.
          if (row.blank === true) continue;
          // Subagent sessions (origin === 'subagent') are filtered out unless
          // the user explicitly enables them in display options.
          const isSubagent = row.origin === 'subagent';
          if (isSubagent && !showSubagents) continue;
          const isArchived = archived.has(id);
          const st = statuses.get(id);
          const running = row.running === true;
          const ws = byWorkspace.get(id);
          const item = {
            id,
            title: row.displayTitle || row.title || String(id),
            workspaceTitle: ws ? ws.title : (row.cwd || ''),
            updatedAt: row.updatedAt || 0,
            // The SessionSummary list-row contract (dsh-api-session-controller
            // lib/types/client/sessions/service.d.ts) carries NO creation-time
            // field: createdAt exists only on SessionWireHeader of an opened
            // session, and no merged SessionProjectionMap entry supplies it in
            // summary payloads. This runtime probe survives a future host update
            // that adds one; until then the Created column renders '-'.
            createdAt: typeof row.createdAt === 'number' ? row.createdAt : 0,
            running,
            archived: isArchived,
            subagent: isSubagent,
            status: st,
          };
          item.category = categoryOf(item);
          items.push(item);
        }
        items.sort((a, b) => {
          const ga = groupOf(a);
          const gb = groupOf(b);
          if (ga !== gb) return ga - gb;
          return b.updatedAt - a.updatedAt;
        });
        return items;
      }, [list, workspaces, statuses, showSubagents]);

      const loading = list.phase !== 'ready' && rows.length === 0;

      // Category filter: a row is listed when its category is checked. With
      // nothing checked at all, an explicit empty-state hint replaces the table.
      const noneSelected = !filters.unread && !filters.running && !filters.read && !filters.archived;
      const filteredRows = rows.filter((row) => filters[row.category] === true);
      const visibleRows = filteredRows.slice(0, renderCount);
      const remaining = filteredRows.length - visibleRows.length;

      const unreadTotal = rows.reduce(
        (count, row) => count + (!row.running && row.status !== undefined && row.status.completionUnread ? 1 : 0), 0);

      if (loading) {
        return h('div', { className: 'sd-page' },
          h('style', null, CSS),
          h('div', { className: 'sd-empty' }, t('loading')),
        );
      }

      return h('div', { className: 'sd-page' },
        h('style', null, CSS),
        h('div', { className: 'sd-head' },
          h('h1', null, t('title')),
          h('p', null, t('intro')),
        ),
        h('div', { className: 'sd-summary' },
          h('span', null, format(t('count'), { n: filteredRows.length })),
          unreadTotal > 0
            ? h('span', { 'data-tone': 'unread' }, format(t('unreadCount'), { n: unreadTotal }))
            : null,
        ),
        h('div', { className: 'sd-filterbar', ref: filterRef },
          h('button', {
            type: 'button',
            className: 'sd-filterbtn',
            'aria-expanded': filterOpen,
            'aria-haspopup': 'true',
            onClick: () => setFilterOpen((open) => !open),
          },
            h('span', null, t('filterOptions')),
            h('span', { className: 'sd-caret', 'aria-hidden': true }, filterOpen ? '▴' : '▾'),
          ),
          filterOpen
            ? h('div', { className: 'sd-filtermenu', role: 'group', 'aria-label': t('filterOptions') },
                h('label', { className: 'sd-toggle', key: 'unread' },
                  h('input', {
                    type: 'checkbox',
                    checked: filters.unread,
                    onChange: () => toggleFilter('unread'),
                  }),
                  h('span', null, t('filterUnread')),
                ),
                h('label', { className: 'sd-toggle', key: 'running' },
                  h('input', {
                    type: 'checkbox',
                    checked: filters.running,
                    onChange: () => toggleFilter('running'),
                  }),
                  h('span', null, t('filterRunning')),
                ),
                h('label', { className: 'sd-toggle', key: 'read' },
                  h('input', {
                    type: 'checkbox',
                    checked: filters.read,
                    onChange: () => toggleFilter('read'),
                  }),
                  h('span', null, t('filterRead')),
                ),
                h('label', { className: 'sd-toggle', key: 'archived' },
                  h('input', {
                    type: 'checkbox',
                    checked: filters.archived,
                    onChange: () => toggleFilter('archived'),
                  }),
                  h('span', null, t('filterArchived')),
                ),
                h('div', { className: 'sd-filterseq' }),
                h('label', { className: 'sd-toggle', key: 'subagents' },
                  h('input', {
                    type: 'checkbox',
                    checked: showSubagents,
                    onChange: toggleSubagents,
                  }),
                  h('span', null, t('filterSubagents')),
                ),
              )
            : null,
        ),
        h('div', { className: 'sd-scroll' },
          noneSelected
            ? h('div', { className: 'sd-empty' }, t('emptyNoCategory'))
            : filteredRows.length === 0
            ? h('div', { className: 'sd-empty' }, t('empty'))
            : h(React.Fragment, null,
              h('table', { className: 'sd-table' },
                h('thead', null, h('tr', null,
                  h('th', null, t('colTitle')),
                  h('th', null, t('colWorkspace')),
                  h('th', null, t('colStatus')),
                  h('th', null, t('colCreated')),
                  h('th', null, t('colUpdated')),
                )),
                h('tbody', null, visibleRows.map((row) => {
                  const st = statusOf(row.running, row.status, t);
                  const unread = !row.running && row.status !== undefined && row.status.completionUnread === true;
                  return h('tr', {
                    key: row.id,
                    className: 'sd-row',
                    'data-unread': unread || undefined,
                    'data-archived': row.archived || undefined,
                    tabIndex: 0,
                    'aria-label': `${t('open')}: ${row.title}`,
                    onClick: () => { props.openSession(row.id); },
                    onKeyDown: (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        props.openSession(row.id);
                      }
                    },
                  },
                    h('td', { className: 'sd-title-cell' },
                      h('span', { className: 'sd-title' }, row.title),
                      row.subagent ? h('span', { className: 'sd-subagent-tag' }, t('subagentTag')) : null,
                      row.archived ? h('span', { className: 'sd-archived-tag' }, t('archivedTag')) : null,
                    ),
                    h('td', null, h('span', { className: 'sd-ws' }, row.workspaceTitle || t('noWorkspace'))),
                    h('td', null, h('span', { className: 'sd-status', 'data-state': st.state },
                      h('span', { className: 'sd-dot', 'data-state': st.state, 'aria-hidden': true }),
                      st.label,
                    )),
                    h('td', null, h('span', { className: 'sd-time' },
                      row.createdAt > 0 ? relativeTime(row.createdAt, now, t) : '-')),
                    h('td', null, h('span', { className: 'sd-time' }, relativeTime(row.updatedAt, now, t))),
                  );
                })),
              ),
              remaining > 0
                ? h('button', {
                    type: 'button',
                    className: 'sd-more',
                    onClick: () => setRenderCount((n) => n + ROWS_PER_PAGE),
                  }, format(t('showMore'), { n: remaining }))
                : null,
            ),
        ),
      );
    }

    return {
      inject: ['slots', 'locale', 'layout', 'sessions', 'workspaces', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-dashboard: dictionaries');
        const t = ctx.locale.bind(NS);

        ctx.effect(() => ctx.slots.inject('main', function* () {
          yield ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            locale: NS,
            inject: () => ({
              t,
              hooks: {
                workspaces: ctx.workspaces.list,
              },
              refresh: () => ctx.sessions.refresh(),
              openSession: (sessionId) => {
                ctx.uiWorkspace.openSession(sessionId);
                try { ctx.layout.selectPanel(null); } catch { /* the conversation is already selected */ }
              },
            }),
          }, SessionsPage);
        }), 'session-dashboard: main panel');

        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 30,
          label: () => t('panel'),
          locale: NS,
        }, SessionsPanelIcon)), 'session-dashboard: sidebar entry');
      },
    };
  },
});
