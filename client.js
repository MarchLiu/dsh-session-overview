window.__ModuleLoader__.load({
  id: '@mars.liu/dsh-session-overview',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'sessionDashboard';
    const PANEL_ID = '@mars.liu/dsh-session-overview:sessions';
    const STATE_URL = '/session-overview/state';
    const POLL_MS = 30000;

    const zh = {
      panel: '会话总览',
      title: '会话状态总览',
      intro: '所有未归档会话一览，实时反映本机会话状态。',
      empty: '暂无会话',
      loading: '正在加载会话…',
      count: '{n} 个会话',
      unreadCount: '{n} 个已完成未读',
      abnormalCount: '{n} 个中断/失败未读',
      waitingCount: '{n} 个等待交互',
      filterUnread: '已完成未读',
      filterInterrupted: '中断未读',
      filterFailed: '失败未读',
      filterWaiting: '等待交互',
      filterRunning: '正在运行的会话',
      filterRead: '已完成已读',
      filterArchived: '已完成已归档',
      groupWaiting: '等待交互',
      groupAbnormal: '中断/失败未读',
      groupUnread: '已停止的未读会话',
      groupRunning: '正在运行的会话',
      groupRead: '已停止的已读会话',
      groupArchived: '已归档会话',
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
      statusInterrupted: '已中断 · 未读',
      statusFailed: '失败 · 未读',
      statusWaiting: '等待交互',
      open: '打开会话',
      justNow: '刚刚',
      minutesAgo: '{n} 分钟前',
      hoursAgo: '{n} 小时前',
      daysAgo: '{n} 天前',
      iconNone: '会话总览 · 无未读',
      iconSome: '会话总览 · 未读：完成 {c}，中断/失败 {f}，等待交互 {w}',
    };

    const en = {
      panel: 'Sessions',
      title: 'Session overview',
      intro: 'Every unarchived session at a glance, live from the local session store.',
      empty: 'No sessions',
      loading: 'Loading sessions…',
      count: '{n} sessions',
      unreadCount: '{n} completed unread',
      abnormalCount: '{n} interrupted/failed unread',
      waitingCount: '{n} waiting for input',
      filterUnread: 'Completed unread',
      filterInterrupted: 'Interrupted unread',
      filterFailed: 'Failed unread',
      filterWaiting: 'Waiting for input',
      filterRunning: 'Running sessions',
      filterRead: 'Completed read',
      filterArchived: 'Archived',
      groupWaiting: 'Waiting for input',
      groupAbnormal: 'Interrupted/failed unread',
      groupUnread: 'Stopped unread sessions',
      groupRunning: 'Running sessions',
      groupRead: 'Stopped read sessions',
      groupArchived: 'Archived sessions',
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
      statusInterrupted: 'Interrupted · unread',
      statusFailed: 'Failed · unread',
      statusWaiting: 'Waiting for input',
      open: 'Open session',
      justNow: 'just now',
      minutesAgo: '{n} min ago',
      hoursAgo: '{n} h ago',
      daysAgo: '{n} d ago',
      iconNone: 'Sessions · no unread',
      iconSome: 'Sessions · unread: {c} completed, {f} interrupted/failed, {w} waiting',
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

    // ==SHARED-LOGIC-BEGIN==
    // Classify a turn/end reason kind into the persisted outcome kind.
    //   completed | blocked | max-tokens  -> 'completed'
    //   error                            -> 'failed'
    //   aborted | interrupted            -> 'interrupted'
    //   forked (and anything unknown)    -> null (ignored: fork seeds only)
    function outcomeKindOfReason(reasonKind) {
      switch (reasonKind) {
        case 'completed':
        case 'blocked':
        case 'max-tokens':
          return 'completed'
        case 'error':
          return 'failed'
        case 'aborted':
        case 'interrupted':
          return 'interrupted'
        default:
          return null
      }
    }

    /**
     * Apply one observed session event to the outcome table.
     * `records` is a plain object keyed by session id; `event` is the wire event.
     * Returns a NEW records object (or the same object when nothing changed) —
     * persistence decides what to write.
     *
     * - turn/start: the latest turn is running; any previous abnormal unread is
     *   superseded (the user continued the session, so prior interruptions no
     *   longer need attention).
     * - turn/end: kind per outcomeKindOfReason; interrupted/failed carry
     *   unread: true, completed carries no unread flag.
     */
    function applyTurnEvent(records, sessionId, event) {
      if (typeof sessionId !== 'string' || !sessionId) return records
      if (!event || typeof event.type !== 'string') return records
      if (event.type === 'turn/start') {
        const turn = typeof event.data?.turn === 'number' ? event.data.turn : 0
        if (!turn) return records
        const existing = records[sessionId]
        if (existing && existing.kind === 'running' && existing.turn === turn) return records
        return {
          ...records,
          [sessionId]: {
            turn,
            kind: 'running',
            seq: typeof event.seq === 'number' ? event.seq : 0,
            at: typeof event.time === 'number' ? event.time : Date.now(),
          },
        }
      }
      if (event.type === 'turn/end') {
        const turn = typeof event.data?.turn === 'number' ? event.data.turn : 0
        if (!turn) return records
        const kind = outcomeKindOfReason(event.data?.reason?.kind)
        if (kind === null) return records
        // A stale end event (lower turn than a newer running record) is ignored:
        // the newer turn owns the outcome.
        const existing = records[sessionId]
        if (existing && existing.turn > turn) return records
        const record = {
          turn,
          kind,
          seq: typeof event.seq === 'number' ? event.seq : 0,
          at: typeof event.time === 'number' ? event.time : Date.now(),
        }
        if (kind === 'interrupted' || kind === 'failed') record.unread = true
        if (existing
          && existing.turn === record.turn
          && existing.kind === record.kind
          && existing.unread === record.unread) return records
        return { ...records, [sessionId]: record }
      }
      return records
    }

    /**
     * Acknowledge one session's abnormal unread outcome.
     * - Unknown session: create an interrupted tombstone with unread false. This
     *   covers crash-leftover sessions the host never observed (no record), so
     *   the client's turnBoundary fallback stops flagging them.
     * - A newer turn than `turn` (when supplied) already owns the outcome: no-op.
     * - A still-running record converts to interrupted + unread false (the user
     *   looked at it; if the host dies mid-turn it must not resurrect as unread).
     * Returns { records, changed } — `records` is a NEW object when changed.
     */
    function acknowledgeOutcome(records, sessionId, turn, now = Date.now()) {
      if (typeof sessionId !== 'string' || !sessionId) return { records, changed: false }
      const existing = records[sessionId]
      if (existing === undefined) {
        const tombstone = { turn: typeof turn === 'number' ? turn : 0, kind: 'interrupted', seq: 0, at: now, unread: false }
        return { records: { ...records, [sessionId]: tombstone }, changed: true }
      }
      if (typeof turn === 'number' && existing.turn > turn) {
        // A newer turn already superseded the acknowledged one.
        return { records, changed: false }
      }
      if (existing.unread !== true && existing.kind !== 'running') {
        return { records, changed: false }
      }
      const next = { ...existing, unread: false }
      if (existing.kind === 'running') next.kind = 'interrupted'
      if (existing.unread === false && next.kind === existing.kind) return { records, changed: false }
      return { records: { ...records, [sessionId]: next }, changed: true }
    }

    /**
     * Derive the display category of one session row.
     *
     * Input shape (all plain JSON):
     *   archived          — the session is archived
     *   running           — the session currently owns a live running agent
     *   nativeUnread      — native completionUnread (host reading records)
     *   nativeFailed      — native completionFailed
     *   waiting           — a pending interaction is awaiting the user
     *   openTurn          — turnBoundary.openTurnStartSeq != null (log says a turn
     *                       never ended — crash leftover when combined with
     *                       running === false)
     *   outcome           — persisted outcome record or undefined
     *
     * Priority: archived > waiting > interruptedUnread > failedUnread
     *           > completedUnread > running > read.
     */
    function deriveCategory(input) {
      const { archived, running, nativeUnread, nativeFailed, waiting, openTurn, outcome } = input
      if (archived === true) return 'archived'
      if (waiting === true) return 'waiting'
      const outcomeKind = outcome && typeof outcome === 'object' ? outcome.kind : undefined
      // Interrupted unread: a persisted interrupted outcome not yet acknowledged,
      // or a crash leftover (the turn log never closed and no agent is running)
      // that no acked record covers. A record with unread === false — including
      // the tombstone — suppresses the crash-leftover fallback.
      const crashLeftover = openTurn === true && running !== true && outcome?.unread !== false
      const interruptedUnread = running !== true && (
        (outcomeKind === 'interrupted' && outcome.unread === true)
        || (outcomeKind === 'running' && outcome.unread !== false)
        || crashLeftover
      )
      if (interruptedUnread) return 'interruptedUnread'
      const failedUnread = (outcomeKind === 'failed' && outcome.unread === true)
        || (nativeUnread === true && nativeFailed === true && outcomeKind !== 'completed')
      if (failedUnread) return 'failedUnread'
      const completedUnread = nativeUnread === true
        && outcomeKind !== 'interrupted'
        && outcomeKind !== 'failed'
      if (completedUnread) return 'completedUnread'
      if (running === true) return 'running'
      return 'read'
    }

    /** Whether a category counts as unread for summaries and the sidebar lamp. */
    function categoryIsUnread(category) {
      return category === 'completedUnread'
        || category === 'interruptedUnread'
        || category === 'failedUnread'
        || category === 'waiting'
    }

    /**
     * Whether the client should send an ack for a session the user opened.
     * Acks are only meaningful for outcome-driven abnormal states: a persisted
     * interrupted/failed unread, a stale running record on a dead session, or a
     * crash leftover. Ordinary native completed-unread is owned by the host
     * reading records, not by this store.
     */
    function outcomeNeedsAck(input) {
      const { running, openTurn, outcome } = input
      if (running === true) return false
      const outcomeKind = outcome && typeof outcome === 'object' ? outcome.kind : undefined
      if ((outcomeKind === 'interrupted' || outcomeKind === 'failed') && outcome.unread === true) return true
      if (outcomeKind === 'running' && outcome.unread !== false) return true
      // Crash leftover with no acked record covering it.
      if (openTurn === true && outcome?.unread !== false) return true
      return false
    }

    /** Sort group for the overview table; lower comes first. */
    function groupOfCategory(category, running, archived) {
      switch (category) {
        case 'waiting': return 0
        case 'interruptedUnread':
        case 'failedUnread': return 1
        case 'completedUnread': return 2
        case 'running': return 3
        default: return archived === true ? 5 : 4
      }
    }

    /**
     * Visual section key of one row on the dashboard. Rows are sorted by
     * groupOfCategory rank, so identical section keys are contiguous; the client
     * emits a section header whenever the key changes. Because the running sort
     * group (3) sits between completedUnread (2) and read (4), the running
     * section lands exactly between the stopped-unread sections above and the
     * stopped-read section below — and unlike those unread sections it never
     * feeds unread reminders, badges or the sidebar lamp.
     *
     * Keys: waiting | abnormal | unread | running | read | archived.
     */
    function groupKeyOf(category) {
      switch (category) {
        case 'waiting': return 'waiting'
        case 'interruptedUnread':
        case 'failedUnread': return 'abnormal'
        case 'completedUnread': return 'unread'
        case 'running': return 'running'
        case 'archived': return 'archived'
        default: return 'read'
      }
    }
    // ==SHARED-LOGIC-END==

    // ── Outcome store: shared polling copy of the Host-persisted turn outcomes.
    // Fails soft: a missing host route (plugin not reloaded yet) or a network
    // error leaves `available` false and never throws into the page.
    function createOutcomeStore() {
      let snapshot = { loaded: false, available: false, sessions: {} };
      let serialized = '';
      const listeners = new Set();
      let timer = null;

      const emit = () => {
        for (const listener of [...listeners]) {
          try { listener(); } catch (error) { console.error('[session-overview] listener error', error); }
        }
      };

      const accept = (sessions) => {
        const text = JSON.stringify(sessions);
        if (text === serialized) return false;
        serialized = text;
        snapshot = { loaded: true, available: true, sessions };
        return true;
      };

      // Polls back off while the route stays unreachable (host plugin not
      // reloaded yet): the console stays quiet, and a later success — after a
      // host restart — restores the normal cadence.
      let failures = 0;
      const pollDelay = () => Math.min(POLL_MS * (2 ** failures), 5 * 60000);

      const refresh = async () => {
        try {
          const response = await fetch(STATE_URL, { credentials: 'same-origin', cache: 'no-store' });
          if (!response.ok) {
            failures = Math.min(failures + 1, 8);
            if (snapshot.available || !snapshot.loaded) {
              snapshot = { ...snapshot, loaded: true, available: false };
              emit();
            }
            return;
          }
          failures = 0;
          const body = await response.json();
          const sessions = body && typeof body === 'object' && body.sessions && typeof body.sessions === 'object'
            ? body.sessions : {};
          if (accept(sessions)) emit();
        } catch {
          failures = Math.min(failures + 1, 8);
          if (snapshot.available || !snapshot.loaded) {
            snapshot = { ...snapshot, loaded: true, available: false };
            emit();
          }
        }
      };

      const schedule = () => {
        if (listeners.size === 0 || typeof window === 'undefined') return;
        timer = window.setTimeout(async () => {
          await refresh();
          schedule();
        }, pollDelay());
      };

      return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener);
          if (listeners.size === 1) {
            void refresh().then(schedule);
          }
          return () => {
            listeners.delete(listener);
            if (listeners.size === 0 && timer !== null) {
              window.clearTimeout(timer);
              timer = null;
            }
          };
        },
        refresh,
        ack(sessionId, turn) {
          // Optimistic local acknowledgement: the POST is fire-and-forget.
          const { records, changed } = acknowledgeOutcome(snapshot.sessions, sessionId, turn);
          if (changed) {
            serialized = JSON.stringify(records);
            snapshot = { ...snapshot, sessions: records };
            emit();
          }
          try {
            fetch(STATE_URL, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'ack', sessionId, turn }),
            }).then(() => { void refresh(); }).catch(() => {});
          } catch { /* offline shells */ }
        },
      };
    }

    const outcomeStore = createOutcomeStore();

    function useOutcomeStore() {
      if (typeof React.useSyncExternalStore === 'function') {
        return React.useSyncExternalStore(outcomeStore.subscribe, outcomeStore.getSnapshot);
      }
      const [, force] = React.useReducer((n) => n + 1, 0);
      React.useEffect(() => outcomeStore.subscribe(force), []);
      return outcomeStore.getSnapshot();
    }

    // Null-safe versions of the framework hooks: on shells that do not merge
    // them the page still renders with reduced data instead of crashing.
    function useSafeHook(hook, fallback) {
      if (typeof hook === 'function') return hook((state) => state);
      return fallback;
    }

    const EMPTY_LIST = { ids: [], byId: {}, phase: 'ready' };
    const EMPTY_MAP = new Map();
    const EMPTY_WS = { items: [], archivedSessionIds: [] };

    /** Derive the full display state of one session row in one place. */
    function deriveRow(row, { archivedSet, statuses, outcomeSessions }) {
      const st = statuses instanceof Map ? statuses.get(row.id) : undefined;
      const outcome = outcomeSessions[row.id];
      const tb = row.projectionValues && row.projectionValues.turnBoundary;
      const input = {
        archived: archivedSet.has(row.id),
        running: row.running === true,
        nativeUnread: st !== undefined && st.completionUnread === true,
        nativeFailed: st !== undefined && st.completionFailed === true,
        waiting: st !== undefined && st.pendingInteraction !== undefined,
        openTurn: tb !== undefined && tb !== null && tb.openTurnStartSeq !== null && tb.openTurnStartSeq !== undefined,
        outcome,
      };
      return { input, category: deriveCategory(input) };
    }

    /**
     * Watch the main view: the session the user is looking at gets its abnormal
     * outcome acknowledged automatically. Covers both opening a session from
     * this dashboard and any other navigation path, via retainedBy.mainView.
     */
    function installOutcomeAcknowledgements(ctx, list) {
      if (!list || typeof list.subscribe !== 'function') return () => {};
      const ackedKeys = new Set();
      const check = () => {
        try {
          const state = list.getSnapshot();
          for (const row of Object.values(state.byId || {})) {
            if (!row || (row.retainedBy?.mainView ?? 0) <= 0) continue;
            const tb = row.projectionValues && row.projectionValues.turnBoundary;
            const outcome = outcomeStore.getSnapshot().sessions[row.id];
            const needs = outcomeNeedsAck({
              running: row.running === true,
              openTurn: tb != null && tb.openTurnStartSeq != null,
              outcome,
            });
            if (!needs) continue;
            const turn = typeof outcome?.turn === 'number' && outcome.turn > 0 ? outcome.turn
              : (tb && typeof tb.lastTurn === 'number' ? tb.lastTurn : 0);
            const key = `${row.id}:${turn}:${outcome ? outcome.kind : 'leftover'}`;
            if (ackedKeys.has(key)) continue;
            ackedKeys.add(key);
            outcomeStore.ack(row.id, turn || undefined);
          }
        } catch (error) {
          console.error('[session-overview] outcome acknowledgement error', error);
        }
      };
      const release = list.subscribe(check);
      const releaseOutcomes = outcomeStore.subscribe(check);
      check();
      return () => { release(); releaseOutcomes(); };
    }

    const CSS = `
.sd-page{box-sizing:border-box;height:100%;display:flex;flex-direction:column;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary)}
.sd-head{padding:24px 28px 0;flex:none}
.sd-head h1{margin:0;font-size:20px;font-weight:600;line-height:28px}
.sd-head p{margin:4px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12.5px;line-height:18px}
.sd-summary{flex:none;padding:16px 28px 8px;display:flex;gap:16px;align-items:center;flex-wrap:wrap;color:var(--dsw-alias-label-secondary);font-size:13px}
.sd-summary [data-tone=unread]{color:var(--dsw-alias-state-success-primary,var(--dsw-alias-state-business-primary));font-weight:500}
.sd-summary [data-tone=abnormal]{color:var(--dsw-alias-state-error-primary);font-weight:500}
.sd-summary [data-tone=waiting]{color:var(--dsw-alias-state-warn-primary);font-weight:500}
.sd-filterbar{position:relative;flex:none;padding:0 28px 8px;display:flex;align-items:center}
.sd-filterbtn{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;cursor:pointer}
@media (hover:hover){.sd-filterbtn:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.sd-filterbtn:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.sd-caret{font-size:10px;line-height:1;color:var(--dsw-alias-label-tertiary)}
.sd-filtermenu{position:absolute;top:100%;left:28px;z-index:20;margin-top:4px;min-width:220px;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,#fff));box-shadow:0 8px 24px rgba(0,0,0,.14);display:flex;flex-direction:column;gap:4px}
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
.sd-row[data-unread=true] .sd-title-cell::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--sd-row-dot,var(--dsw-alias-state-business-primary));margin-right:8px;vertical-align:1px}
.sd-row[data-archived=true]{opacity:.55}
.sd-grouphead td{padding:14px 10px 4px;border-bottom:none;color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:600;line-height:16px;letter-spacing:.02em}
.sd-grouphead .sd-groupname{display:inline-flex;align-items:center;gap:6px}
.sd-grouphead .sd-groupcount{font-weight:400}
.sd-title{color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.sd-archived-tag{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-weight:400;vertical-align:1px}
.sd-subagent-tag{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-weight:400;vertical-align:1px}
.sd-ws{color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;font-size:12.5px}
.sd-time{color:var(--dsw-alias-label-tertiary);white-space:nowrap;font-variant-numeric:tabular-nums}
.sd-status{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
.sd-dot{width:8px;height:8px;border-radius:50%;flex:none}
.sd-dot[data-state=running]{background:var(--dsw-alias-state-business-primary)}
.sd-dot[data-state=unread]{background:var(--dsw-alias-state-success-primary,var(--dsw-alias-state-business-primary))}
.sd-dot[data-state=interrupted],.sd-dot[data-state=failed]{background:var(--dsw-alias-state-error-primary)}
.sd-dot[data-state=waiting]{background:var(--dsw-alias-state-warn-primary)}
.sd-dot[data-state=idle]{background:var(--dsw-alias-border-l1)}
.sd-status[data-state=unread]{color:var(--dsw-alias-state-success-primary,var(--dsw-alias-state-business-primary));font-weight:500}
.sd-status[data-state=interrupted],.sd-status[data-state=failed]{color:var(--dsw-alias-state-error-primary)}
.sd-status[data-state=waiting]{color:var(--dsw-alias-state-warn-primary);font-weight:500}
.sd-empty{padding:64px 0;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px}
.sd-more{display:block;margin:16px auto 0;padding:6px 18px;border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;cursor:pointer}
@media (hover:hover){.sd-more:hover{background:var(--dsw-alias-interactive-bg-hover)}}
`;

    /** The unlit traffic-light glyph: monochrome, used when nothing is unread
     *  and as the fallback when framework hooks are unavailable. */
    function TrafficLightSvg({ size, lit }) {
      const bulb = (cy, color) => h('circle', {
        cx: 10, cy, r: 2.5,
        fill: color === null ? 'none' : color,
        stroke: color === null ? 'currentColor' : color,
        strokeWidth: color === null ? 1 : 0,
      });
      return h('svg', {
        width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true,
      },
        h('rect', { x: 5.5, y: 1.5, width: 9, height: 17, rx: 4.5, stroke: 'currentColor', strokeWidth: 1.4 }),
        bulb(5, lit.red),
        bulb(10, lit.amber),
        bulb(15, lit.green),
      );
    }

    function TrafficLightIconInner(props) {
      const size = typeof props.size === 'number' ? props.size : 20;
      const t = props.t;
      // Counts deliberately ignore the dashboard's filter state: the sidebar
      // lamp reflects every unarchived main session, whatever the user is
      // currently looking at in the panel.
      const list = useSafeHook(props.useSessions, EMPTY_LIST);
      const statuses = useSafeHook(props.useSessionStatus, EMPTY_MAP);
      const workspaces = useSafeHook(props.useWorkspaces, EMPTY_WS);
      const outcomes = useOutcomeStore();
      const archivedSet = React.useMemo(() => new Set(workspaces.archivedSessionIds || []), [workspaces]);

      const counts = React.useMemo(() => {
        const tally = { green: 0, red: 0, amber: 0 };
        for (const id of list.ids || []) {
          const row = list.byId[id];
          if (row === undefined || row.blank === true) continue;
          if (row.origin === 'subagent') continue;
          if (archivedSet.has(id)) continue;
          const { category } = deriveRow({ ...row, id }, { archivedSet, statuses, outcomeSessions: outcomes.sessions });
          if (category === 'completedUnread') tally.green += 1;
          else if (category === 'interruptedUnread' || category === 'failedUnread') tally.red += 1;
          else if (category === 'waiting') tally.amber += 1;
        }
        return tally;
      }, [list, statuses, outcomes, archivedSet]);

      const lit = {
        red: counts.red > 0 ? 'var(--dsw-alias-state-error-primary,#e5484d)' : null,
        amber: counts.amber > 0 ? 'var(--dsw-alias-state-warn-primary,#f5a524)' : null,
        green: counts.green > 0 ? 'var(--dsw-alias-state-success-primary,#30a46c)' : null,
      };
      const anyLit = lit.red !== null || lit.amber !== null || lit.green !== null;
      const label = anyLit
        ? format(t('iconSome'), { c: counts.green, f: counts.red, w: counts.amber })
        : t('iconNone');
      return h('span', {
        title: label,
        style: { display: 'inline-flex', lineHeight: 0, color: 'currentColor' },
      }, h('svg', {
        width: size, height: size, viewBox: '0 0 20 20', fill: 'none',
        role: 'img', 'aria-label': label,
      },
        h('rect', { x: 5.5, y: 1.5, width: 9, height: 17, rx: 4.5, stroke: 'currentColor', strokeWidth: 1.4 }),
        h('circle', {
          cx: 10, cy: 5, r: 2.5,
          fill: lit.red === null ? 'none' : lit.red,
          stroke: lit.red === null ? 'currentColor' : 'none',
          strokeWidth: lit.red === null ? 1 : 0,
        }),
        h('circle', {
          cx: 10, cy: 10, r: 2.5,
          fill: lit.amber === null ? 'none' : lit.amber,
          stroke: lit.amber === null ? 'currentColor' : 'none',
          strokeWidth: lit.amber === null ? 1 : 0,
        }),
        h('circle', {
          cx: 10, cy: 15, r: 2.5,
          fill: lit.green === null ? 'none' : lit.green,
          stroke: lit.green === null ? 'currentColor' : 'none',
          strokeWidth: lit.green === null ? 1 : 0,
        }),
      ));
    }

    /** Error boundary: shells without the merged hooks degrade to the unlit
     *  monochrome glyph instead of breaking the sidebar. */
    class TrafficLightBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { failed: false };
      }
      static getDerivedStateFromError() { return { failed: true }; }
      componentDidCatch(error) { console.error('[session-overview] sidebar icon failed', error); }
      render() {
        if (this.state.failed) return h(TrafficLightSvg, { size: this.props.size || 20, lit: { red: null, amber: null, green: null } });
        return h(TrafficLightIconInner, this.props);
      }
    }

    function SessionsPanelIcon(props) {
      return h(TrafficLightBoundary, props);
    }

    function statusOf(category, running, t) {
      switch (category) {
        case 'waiting': return { state: 'waiting', label: t('statusWaiting') };
        case 'interruptedUnread': return { state: 'interrupted', label: t('statusInterrupted') };
        case 'failedUnread': return { state: 'failed', label: t('statusFailed') };
        case 'completedUnread': return { state: 'unread', label: t('statusUnread') };
        case 'running': return { state: 'running', label: t('statusRunning') };
        default: return { state: 'idle', label: t('statusIdle') };
      }
    }

    const FILTER_KEYS = ['unread', 'interrupted', 'failed', 'waiting', 'running', 'read', 'archived'];
    const FILTER_LABEL_KEYS = {
      unread: 'filterUnread',
      interrupted: 'filterInterrupted',
      failed: 'filterFailed',
      waiting: 'filterWaiting',
      running: 'filterRunning',
      read: 'filterRead',
      archived: 'filterArchived',
    };
    const CATEGORY_TO_FILTER = {
      completedUnread: 'unread',
      interruptedUnread: 'interrupted',
      failedUnread: 'failed',
      waiting: 'waiting',
      running: 'running',
      read: 'read',
      archived: 'archived',
    };

    // Visual section grouping of the dashboard table. Sections are built in
    // encounter order from the already-sorted row stream, so their order is
    // exactly the sort order of groupOfCategory: waiting first, then the
    // stopped-unread groups (interrupted/failed, then completed), then the
    // running group sandwiched before the stopped-read group, archived last.
    // Running rows are listed here but — unlike the unread groups — never
    // count towards unread reminders, badges or the sidebar lamp
    // (see categoryIsUnread).
    const GROUP_LABEL_KEYS = {
      waiting: 'groupWaiting',
      abnormal: 'groupAbnormal',
      unread: 'groupUnread',
      running: 'groupRunning',
      read: 'groupRead',
      archived: 'groupArchived',
    };
    const GROUP_DOT_STATES = {
      waiting: 'waiting',
      abnormal: 'interrupted',
      unread: 'unread',
      running: 'running',
      read: 'idle',
      archived: 'idle',
    };

    // groupKeyOf lives in the shared logic block above (lib/session-derive.mjs).

    function renderSessionRow(row, now, t, openSession) {
      const st = statusOf(row.category, row.running, t);
      const unread = categoryIsUnread(row.category);
      const dotColor = st.state === 'interrupted' || st.state === 'failed'
        ? 'var(--dsw-alias-state-error-primary)'
        : st.state === 'waiting'
          ? 'var(--dsw-alias-state-warn-primary)'
          : st.state === 'unread'
            ? 'var(--dsw-alias-state-success-primary,var(--dsw-alias-state-business-primary))'
            : 'var(--dsw-alias-state-business-primary)';
      return h('tr', {
        key: row.id,
        className: 'sd-row',
        'data-unread': unread || undefined,
        'data-archived': row.archived || undefined,
        style: unread ? { '--sd-row-dot': dotColor } : undefined,
        tabIndex: 0,
        'aria-label': `${t('open')}: ${row.title}`,
        onClick: () => { openSession(row.id); },
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openSession(row.id);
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
    }

    const INITIAL_ROWS = 100;
    const ROWS_PER_PAGE = 200;

    function SessionsPage(props) {
      const t = props.t;
      const list = useSafeHook(props.useSessions, EMPTY_LIST);
      const statuses = useSafeHook(props.useSessionStatus, EMPTY_MAP);
      const workspaces = useSafeHook(props.useWorkspaces, EMPTY_WS);
      const outcomes = useOutcomeStore();
      const [now, setNow] = React.useState(() => Date.now());
      // Session-only filter state. Default: every unread category is selected
      // (including interrupted, failed and waiting) so a Host restart never
      // hides a session that needs attention. Running sessions default to
      // visible too: they form their own panel group (between the stopped
      // unread and stopped read groups) but never feed the unread badges or
      // the sidebar lamp.
      const [filters, setFilters] = React.useState({
        unread: true,
        interrupted: true,
        failed: true,
        waiting: true,
        running: true,
        read: false,
        archived: false,
      });
      const [showSubagents, setShowSubagents] = React.useState(false);
      const [filterOpen, setFilterOpen] = React.useState(false);
      const filterRef = React.useRef(null);
      const [renderCount, setRenderCount] = React.useState(INITIAL_ROWS);

      const toggleFilter = (key) => {
        setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
        setRenderCount(INITIAL_ROWS);
      };
      const toggleSubagents = () => {
        setShowSubagents((prev) => !prev);
        setRenderCount(INITIAL_ROWS);
      };

      React.useEffect(() => {
        if (typeof props.refresh === 'function') {
          props.refresh().catch(() => {});
        }
        void outcomeStore.refresh();
        const timer = setInterval(() => setNow(Date.now()), 60000);
        return () => clearInterval(timer);
      }, []);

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
        const archivedSet = new Set(workspaces.archivedSessionIds || []);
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
          const isSubagent = row.origin === 'subagent';
          if (isSubagent && !showSubagents) continue;
          const ws = byWorkspace.get(id);
          const { input, category } = deriveRow(
            { ...row, id },
            { archivedSet, statuses, outcomeSessions: outcomes.sessions },
          );
          const item = {
            id,
            title: row.displayTitle || row.title || String(id),
            workspaceTitle: ws ? ws.title : (row.cwd || ''),
            updatedAt: row.updatedAt || 0,
            // The SessionSummary list-row contract carries no creation time;
            // the probe survives a future host update that adds one.
            createdAt: typeof row.createdAt === 'number' ? row.createdAt : 0,
            running: row.running === true,
            archived: input.archived,
            subagent: isSubagent,
            category,
          };
          items.push(item);
        }
        items.sort((a, b) => {
          const ga = groupOfCategory(a.category, a.running, a.archived);
          const gb = groupOfCategory(b.category, b.running, b.archived);
          if (ga !== gb) return ga - gb;
          return b.updatedAt - a.updatedAt;
        });
        return items;
      }, [list, workspaces, statuses, outcomes, showSubagents]);

      const loading = list.phase !== 'ready' && rows.length === 0;

      const noneSelected = FILTER_KEYS.every((key) => filters[key] !== true);
      const filteredRows = rows.filter((row) => filters[CATEGORY_TO_FILTER[row.category]] === true);

      // Bucket the filtered rows into their visual sections (already sorted,
      // so each group is contiguous) and paginate across the group stream:
      // every visible group keeps its header next to at least one of its rows.
      const sections = React.useMemo(() => {
        // Rows are sorted by groupOfCategory rank, so identical group keys are
        // contiguous. Encounter order therefore preserves the intended group
        // order without duplicating it in a second hand-maintained list.
        const result = [];
        let current = null;
        for (const row of filteredRows) {
          const key = groupKeyOf(row.category);
          if (current === null || current.key !== key) {
            current = { key, rows: [] };
            result.push(current);
          }
          current.rows.push(row);
        }
        return result;
      }, [filteredRows]);

      const visibleSections = [];
      let shown = 0;
      for (const section of sections) {
        if (shown >= renderCount) break;
        const take = section.rows.slice(0, renderCount - shown);
        if (take.length > 0) {
          visibleSections.push({ key: section.key, rows: take, total: section.rows.length });
          shown += take.length;
        }
      }
      const remaining = filteredRows.length - shown;

      const unreadTotal = rows.reduce((count, row) => count + (row.category === 'completedUnread' ? 1 : 0), 0);
      const abnormalTotal = rows.reduce((count, row) =>
        count + (row.category === 'interruptedUnread' || row.category === 'failedUnread' ? 1 : 0), 0);
      const waitingTotal = rows.reduce((count, row) => count + (row.category === 'waiting' ? 1 : 0), 0);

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
          abnormalTotal > 0
            ? h('span', { 'data-tone': 'abnormal' }, format(t('abnormalCount'), { n: abnormalTotal }))
            : null,
          waitingTotal > 0
            ? h('span', { 'data-tone': 'waiting' }, format(t('waitingCount'), { n: waitingTotal }))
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
                FILTER_KEYS.map((key) => h('label', { className: 'sd-toggle', key },
                  h('input', {
                    type: 'checkbox',
                    checked: filters[key],
                    onChange: () => toggleFilter(key),
                  }),
                  h('span', null, t(FILTER_LABEL_KEYS[key])),
                )),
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
                h('tbody', null, visibleSections.flatMap((section) => {
                  const head = h('tr', { key: `group:${section.key}`, className: 'sd-grouphead' },
                    h('td', { colSpan: 5 },
                      h('span', { className: 'sd-groupname' },
                        h('span', {
                          className: 'sd-dot',
                          'data-state': GROUP_DOT_STATES[section.key],
                          'aria-hidden': true,
                        }),
                        t(GROUP_LABEL_KEYS[section.key]),
                        h('span', { className: 'sd-groupcount' }, `(${section.total})`),
                      ),
                    ),
                  );
                  return [head, ...section.rows.map((row) => renderSessionRow(row, now, t, props.openSession))];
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
          inject: () => ({ t }),
        }, SessionsPanelIcon)), 'session-dashboard: sidebar entry');

        // Automatic outcome acknowledgement for the session in the main view.
        ctx.effect(() => installOutcomeAcknowledgements(ctx, ctx.sessions && ctx.sessions.list),
          'session-dashboard: outcome acknowledgements');
      },
    };
  },
});
