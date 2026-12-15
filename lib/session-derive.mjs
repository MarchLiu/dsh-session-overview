/**
 * Shared pure session-derivation logic for dsh-session-overview.
 *
 * CANONICAL SOURCE — the exact text of this file (below, without this header
 * comment and without the trailing `export` statement) is embedded verbatim in
 * client.js inside the markers `// ==SHARED-LOGIC-BEGIN==` /
 * `// ==SHARED-LOGIC-END==` (client.js is a plain script evaluated by the DSH
 * client module loader and cannot import). tests/sync.test.mjs asserts the two
 * copies stay identical. Edit here, then copy into client.js.
 */

// Classify a turn/end reason kind into the persisted outcome kind.
//   completed | blocked | max-tokens  -> 'completed'
//   error                            -> 'failed'
//   aborted | interrupted            -> 'interrupted'
//   forked (and anything unknown)    -> null (ignored: fork seeds only)
export function outcomeKindOfReason(reasonKind) {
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
export function applyTurnEvent(records, sessionId, event) {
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
export function acknowledgeOutcome(records, sessionId, turn, now = Date.now()) {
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
export function deriveCategory(input) {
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
export function categoryIsUnread(category) {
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
export function outcomeNeedsAck(input) {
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
export function groupOfCategory(category, running, archived) {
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
export function groupKeyOf(category) {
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
