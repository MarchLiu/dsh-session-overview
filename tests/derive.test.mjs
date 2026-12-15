import test from 'node:test'
import assert from 'node:assert/strict'

import {
  outcomeKindOfReason,
  applyTurnEvent,
  acknowledgeOutcome,
  deriveCategory,
  categoryIsUnread,
  outcomeNeedsAck,
  groupOfCategory,
  groupKeyOf,
} from '../lib/session-derive.mjs'

// ── turn/end reason classification ───────────────────────────────────────────

test('outcomeKindOfReason classifies every documented reason kind', () => {
  assert.equal(outcomeKindOfReason('completed'), 'completed')
  assert.equal(outcomeKindOfReason('blocked'), 'completed')
  assert.equal(outcomeKindOfReason('max-tokens'), 'completed')
  assert.equal(outcomeKindOfReason('error'), 'failed')
  assert.equal(outcomeKindOfReason('aborted'), 'interrupted')
  assert.equal(outcomeKindOfReason('interrupted'), 'interrupted')
  assert.equal(outcomeKindOfReason('forked'), null)
  assert.equal(outcomeKindOfReason(undefined), null)
  assert.equal(outcomeKindOfReason('future-unknown-kind'), null)
})

// ── event application ────────────────────────────────────────────────────────

test('turn/start records a running outcome, superseding abnormal unread', () => {
  let records = {}
  records = applyTurnEvent(records, 's1', { type: 'turn/start', seq: 10, data: { turn: 1 } })
  assert.deepEqual(records.s1, { turn: 1, kind: 'running', seq: 10, at: records.s1.at })
  assert.equal(records.s1.unread, undefined)

  // interrupted unread, then a new turn starts: superseded, no leftover unread
  records = applyTurnEvent(records, 's1', { type: 'turn/end', seq: 11, data: { turn: 1, reason: { kind: 'interrupted' } } })
  assert.equal(records.s1.kind, 'interrupted')
  assert.equal(records.s1.unread, true)
  records = applyTurnEvent(records, 's1', { type: 'turn/start', seq: 12, data: { turn: 2 } })
  assert.equal(records.s1.kind, 'running')
  assert.equal(records.s1.turn, 2)
  assert.equal(records.s1.unread, undefined)
})

test('turn/end error records failed with unread true', () => {
  const records = applyTurnEvent({}, 's1', { type: 'turn/end', seq: 5, data: { turn: 3, reason: { kind: 'error' } } })
  assert.equal(records.s1.kind, 'failed')
  assert.equal(records.s1.unread, true)
  assert.equal(records.s1.turn, 3)
})

test('event.time (the wire field) is carried into the record at timestamp', () => {
  // SessionEvent wire shape is {type, seq, time, data} — no `at`.
  const started = applyTurnEvent({}, 's1', { type: 'turn/start', seq: 1, time: 1700000000000, data: { turn: 1 } })
  assert.equal(started.s1.at, 1700000000000)
  const ended = applyTurnEvent({}, 's2', { type: 'turn/end', seq: 2, time: 1700000001000, data: { turn: 1, reason: { kind: 'interrupted' } } })
  assert.equal(ended.s2.at, 1700000001000)
  // an event without time still falls back to a finite timestamp
  const fallback = applyTurnEvent({}, 's3', { type: 'turn/end', seq: 2, data: { turn: 1, reason: { kind: 'completed' } } })
  assert.equal(typeof fallback.s3.at, 'number')
  assert.ok(fallback.s3.at > 0)
})

test('turn/end completed carries no unread flag; forked is ignored', () => {
  let records = applyTurnEvent({}, 's1', { type: 'turn/end', seq: 5, data: { turn: 1, reason: { kind: 'completed' } } })
  assert.equal(records.s1.kind, 'completed')
  assert.equal(records.s1.unread, undefined)
  const before = records
  records = applyTurnEvent(records, 's1', { type: 'turn/end', seq: 6, data: { turn: 2, reason: { kind: 'forked' } } })
  assert.equal(records, before) // unchanged object identity
})

test('stale turn/end for an older turn never overwrites a newer record', () => {
  let records = applyTurnEvent({}, 's1', { type: 'turn/start', seq: 20, data: { turn: 5 } })
  records = applyTurnEvent(records, 's1', { type: 'turn/end', seq: 21, data: { turn: 3, reason: { kind: 'interrupted' } } })
  assert.equal(records.s1.kind, 'running')
  assert.equal(records.s1.turn, 5)
})

test('unknown event types and malformed inputs are no-ops', () => {
  const records = {}
  assert.equal(applyTurnEvent(records, 's1', { type: 'session/title', data: {} }), records)
  assert.equal(applyTurnEvent(records, '', { type: 'turn/start', data: { turn: 1 } }), records)
  assert.equal(applyTurnEvent(records, 's1', null), records)
  assert.equal(applyTurnEvent(records, 's1', { type: 'turn/start', data: {} }), records)
})

// ── acknowledgement ──────────────────────────────────────────────────────────

test('ack clears abnormal unread in place by turn', () => {
  let records = applyTurnEvent({}, 's1', { type: 'turn/end', seq: 5, data: { turn: 2, reason: { kind: 'error' } } })
  const { records: next, changed } = acknowledgeOutcome(records, 's1', 2)
  assert.equal(changed, true)
  assert.equal(next.s1.unread, false)
  assert.equal(next.s1.kind, 'failed') // kind survives: it is still a failed outcome
})

test('ack of a running record converts it to interrupted unread false', () => {
  let records = applyTurnEvent({}, 's1', { type: 'turn/start', seq: 5, data: { turn: 2 } })
  const { records: next, changed } = acknowledgeOutcome(records, 's1', 2)
  assert.equal(changed, true)
  assert.equal(next.s1.kind, 'interrupted')
  assert.equal(next.s1.unread, false)
})

test('ack of an unknown session plants an interrupted tombstone', () => {
  const { records, changed } = acknowledgeOutcome({}, 'ghost', 7)
  assert.equal(changed, true)
  assert.equal(records.ghost.kind, 'interrupted')
  assert.equal(records.ghost.unread, false)
})

test('ack never overwrites a newer turn outcome', () => {
  let records = applyTurnEvent({}, 's1', { type: 'turn/start', seq: 9, data: { turn: 4 } })
  const before = records
  const { records: next, changed } = acknowledgeOutcome(records, 's1', 2)
  assert.equal(changed, false)
  assert.equal(next, before)
})

test('ack is idempotent for already-quiet records', () => {
  const records = { s1: { turn: 1, kind: 'completed', seq: 1, at: 1 } }
  const { records: next, changed } = acknowledgeOutcome(records, 's1', 1)
  assert.equal(changed, false)
  assert.equal(next, records)
})

// ── restart semantics ────────────────────────────────────────────────────────

test('a record still running after restart counts as interrupted unread', () => {
  // Simulates the post-restart client merge: the persisted outcome is
  // 'running' but the session list reports no live agent.
  const category = deriveCategory({
    archived: false,
    running: false,
    nativeUnread: false,
    nativeFailed: false,
    waiting: false,
    openTurn: true,
    outcome: { turn: 3, kind: 'running', seq: 9, at: 1 },
  })
  assert.equal(category, 'interruptedUnread')
  assert.equal(categoryIsUnread(category), true)
})

test('an acked running-turn leftover stays quiet', () => {
  const category = deriveCategory({
    archived: false,
    running: false,
    nativeUnread: false,
    nativeFailed: false,
    waiting: false,
    openTurn: true,
    outcome: { turn: 3, kind: 'interrupted', seq: 9, at: 1, unread: false },
  })
  assert.equal(category, 'read')
})

test('crash leftover without any host record is interrupted unread, tombstone silences it', () => {
  const input = {
    archived: false, running: false, nativeUnread: false, nativeFailed: false,
    waiting: false, openTurn: true, outcome: undefined,
  }
  assert.equal(deriveCategory(input), 'interruptedUnread')
  // after the tombstone ack:
  assert.equal(deriveCategory({ ...input, outcome: { turn: 0, kind: 'interrupted', seq: 0, at: 1, unread: false } }), 'read')
})

test('crash leftover never fires while the session is actually running', () => {
  const input = {
    archived: false, running: true, nativeUnread: false, nativeFailed: false,
    waiting: false, openTurn: true, outcome: { turn: 2, kind: 'running', seq: 5, at: 1 },
  }
  assert.equal(deriveCategory(input), 'running')
})

// ── category precedence ──────────────────────────────────────────────────────

const base = {
  archived: false, running: false, nativeUnread: false, nativeFailed: false,
  waiting: false, openTurn: false, outcome: undefined,
}

test('archived dominates every other state', () => {
  assert.equal(deriveCategory({ ...base, archived: true, waiting: true, nativeUnread: true }), 'archived')
})

test('waiting outranks unread and running', () => {
  assert.equal(deriveCategory({ ...base, waiting: true, nativeUnread: true }), 'waiting')
  assert.equal(deriveCategory({ ...base, waiting: true, running: true }), 'waiting')
  assert.equal(categoryIsUnread('waiting'), true)
})

test('interrupted unread outranks native completed unread', () => {
  // Native reading records count interrupted turns as completed: the persisted
  // outcome must win.
  assert.equal(deriveCategory({
    ...base,
    nativeUnread: true,
    outcome: { turn: 1, kind: 'interrupted', seq: 1, at: 1, unread: true },
  }), 'interruptedUnread')
})

test('failed unread: outcome record and native fallback both classify', () => {
  assert.equal(deriveCategory({
    ...base,
    outcome: { turn: 1, kind: 'failed', seq: 1, at: 1, unread: true },
  }), 'failedUnread')
  // host route unavailable: native unread+failed still lands in failedUnread
  assert.equal(deriveCategory({ ...base, nativeUnread: true, nativeFailed: true }), 'failedUnread')
})

test('completed unread requires no abnormal outcome overriding it', () => {
  assert.equal(deriveCategory({ ...base, nativeUnread: true }), 'completedUnread')
  assert.equal(deriveCategory({
    ...base, nativeUnread: true,
    outcome: { turn: 1, kind: 'failed', seq: 1, at: 1, unread: true },
  }), 'failedUnread')
})

test('plain idle and running classify as read/running', () => {
  assert.equal(deriveCategory(base), 'read')
  assert.equal(deriveCategory({ ...base, running: true }), 'running')
  assert.equal(categoryIsUnread('running'), false)
  assert.equal(categoryIsUnread('read'), false)
})

// ── ack decisions ────────────────────────────────────────────────────────────

test('outcomeNeedsAck fires for outcome-driven abnormal states only', () => {
  assert.equal(outcomeNeedsAck({
    running: false, openTurn: false,
    outcome: { turn: 1, kind: 'failed', seq: 1, at: 1, unread: true },
  }), true)
  assert.equal(outcomeNeedsAck({
    running: false, openTurn: true, outcome: undefined,
  }), true)
  assert.equal(outcomeNeedsAck({
    running: false, openTurn: false,
    outcome: { turn: 1, kind: 'failed', seq: 1, at: 1, unread: false },
  }), false)
  assert.equal(outcomeNeedsAck({ running: false, openTurn: false, outcome: undefined }), false)
  assert.equal(outcomeNeedsAck({
    running: true, openTurn: true,
    outcome: { turn: 1, kind: 'running', seq: 1, at: 1 },
  }), false) // live turn: never ack
})

// ── grouping ─────────────────────────────────────────────────────────────────

test('group ordering puts attention-needing categories first, archived last', () => {
  const waiting = groupOfCategory('waiting', false, false)
  const interrupted = groupOfCategory('interruptedUnread', false, false)
  const failed = groupOfCategory('failedUnread', false, false)
  const unread = groupOfCategory('completedUnread', false, false)
  const running = groupOfCategory('running', true, false)
  const read = groupOfCategory('read', false, false)
  const archived = groupOfCategory('archived', false, true)
  // interrupted and failed unread share one attention group
  assert.equal(interrupted, failed)
  const order = [waiting, interrupted, unread, running, read, archived]
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(order[i] > order[i - 1], `group ${i} should sort after group ${i - 1}`)
  }
})

// ── acceptance: running group placement and unread exclusion ────────────────

test('the running section sorts exactly between the stopped unread and stopped read sections', () => {
  // Stopped-unread sections: interrupted/failed (shared rank) and completed.
  const unreadRanks = [
    groupOfCategory('interruptedUnread', false, false),
    groupOfCategory('failedUnread', false, false),
    groupOfCategory('completedUnread', false, false),
  ]
  const runningRank = groupOfCategory('running', true, false)
  const readRank = groupOfCategory('read', false, false)
  const archivedRank = groupOfCategory('archived', false, true)
  for (const rank of unreadRanks) {
    assert.ok(runningRank > rank, 'running must sort after every stopped-unread group')
  }
  assert.ok(runningRank < readRank, 'running must sort before stopped read sessions')
  assert.ok(runningRank < archivedRank, 'running must sort before archived sessions')
})

test('groupKeyOf maps categories onto the visual sections in sort-contiguous order', () => {
  assert.equal(groupKeyOf('waiting'), 'waiting')
  assert.equal(groupKeyOf('interruptedUnread'), 'abnormal')
  assert.equal(groupKeyOf('failedUnread'), 'abnormal')
  assert.equal(groupKeyOf('completedUnread'), 'unread')
  assert.equal(groupKeyOf('running'), 'running')
  assert.equal(groupKeyOf('read'), 'read')
  assert.equal(groupKeyOf('archived'), 'archived')
  // Contiguity: categories sharing a sort rank must share a section key, and
  // distinct section keys must not interleave (a later rank never maps back
  // to an earlier section).
  const sequence = ['waiting', 'interruptedUnread', 'failedUnread', 'completedUnread', 'running', 'read', 'archived']
  const keys = sequence.map((category) => groupKeyOf(category))
  const seen = new Set()
  for (let i = 0; i < keys.length; i += 1) {
    if (i > 0 && keys[i] !== keys[i - 1]) {
      assert.equal(seen.has(keys[i]), false, `section ${keys[i]} reappears — groups would interleave`)
    }
    seen.add(keys[i])
  }
})

test('the running category never counts as unread for summaries, badges or the lamp', () => {
  assert.equal(categoryIsUnread('running'), false)
  // And a genuinely running session derives to the running category even with
  // an open turn or a persisted running outcome — so it cannot light the lamp.
  assert.equal(deriveCategory({ ...base, running: true }), 'running')
  assert.equal(deriveCategory({
    ...base, running: true, openTurn: true,
    outcome: { turn: 1, kind: 'running', seq: 1, at: 1 },
  }), 'running')
})
