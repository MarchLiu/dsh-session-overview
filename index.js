/**
 * Host half of @mars.liu/dsh-session-overview.
 *
 * Persists per-session turn outcomes (running / completed / interrupted /
 * failed) under $DSH_HOME/storages/dsh-session-overview/state.json so that
 * interrupted and failed sessions survive a Host restart, and exposes them to
 * the browser half through the same-origin routes:
 *
 *   GET  /session-overview/state          -> { sessions: { [id]: record } }
 *   POST /session-overview/state          -> { action: 'ack', sessionId, turn? }
 *
 * Failure-safe on purpose: a corrupt state file, write errors or route errors
 * must never take down the Host or affect session execution — every fallible
 * step is contained and logged.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { applyTurnEvent, acknowledgeOutcome } from './lib/session-derive.mjs'

export const name = 'dsh-session-overview'

/** Routes ride the Web host's HTTP server; session events need no injection. */
export const inject = ['webServer']

/** Completed outcomes older than this are pruned on write — they carry no
 *  unread semantics and exist only for turn matching. */
const COMPLETED_RETENTION_MS = 7 * 24 * 3600 * 1000
const MAX_BODY_BYTES = 64 * 1024

function defaultStateDir() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'storages', 'dsh-session-overview')
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
      if (data.length > MAX_BODY_BYTES) {
        reject(new Error('body too large'))
        req.destroy()
      }
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

function json(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

/** Validate one loaded record; unknown shapes are dropped. */
function validRecord(rec) {
  if (rec === null || typeof rec !== 'object') return undefined
  if (typeof rec.turn !== 'number' || !Number.isFinite(rec.turn)) return undefined
  if (!['running', 'completed', 'interrupted', 'failed'].includes(rec.kind)) return undefined
  const clean = {
    turn: rec.turn,
    kind: rec.kind,
    seq: typeof rec.seq === 'number' ? rec.seq : 0,
    at: typeof rec.at === 'number' ? rec.at : 0,
  }
  if (rec.unread === true || rec.unread === false) clean.unread = rec.unread
  return clean
}

export function apply(ctx, config = {}) {
  const log = ctx.logger
  const stateDir = config.stateDir || defaultStateDir()
  const statePath = join(stateDir, 'state.json')

  /** @type {Record<string, object>} in-memory outcome table. */
  let records = {}

  // ── load (corruption-safe: a broken file starts a fresh table, never throws)
  try {
    mkdirSync(stateDir, { recursive: true })
    if (existsSync(statePath)) {
      const parsed = JSON.parse(readFileSync(statePath, 'utf8'))
      const sessions = parsed && typeof parsed === 'object' ? parsed.sessions : undefined
      if (sessions && typeof sessions === 'object') {
        for (const [id, rec] of Object.entries(sessions)) {
          const clean = validRecord(rec)
          if (clean !== undefined) records[id] = clean
        }
      }
    }
  } catch (error) {
    log?.warn?.('[dsh-session-overview] state file unreadable; starting fresh: %s', error?.message)
    records = {}
    try {
      renameSync(statePath, `${statePath}.corrupt-${Date.now()}`)
    } catch { /* quarantine is best-effort */ }
  }

  // ── persist (serialized, atomic via write+rename; errors never propagate)
  let queue = Promise.resolve()
  const persist = () => {
    queue = queue.then(() => {
      try {
        mkdirSync(stateDir, { recursive: true })
        const tmp = `${statePath}.tmp-${process.pid}`
        writeFileSync(tmp, JSON.stringify({ version: 1, sessions: records }))
        renameSync(tmp, statePath)
      } catch (error) {
        log?.warn?.('[dsh-session-overview] failed to persist state: %s', error?.message)
      }
    }).catch(() => {})
    return queue
  }

  const prune = () => {
    const cutoff = Date.now() - COMPLETED_RETENTION_MS
    for (const [id, rec] of Object.entries(records)) {
      if (rec.kind === 'completed' && rec.at > 0 && rec.at < cutoff) {
        const { [id]: _dropped, ...rest } = records
        records = rest
      }
    }
  }

  // ── observe session events
  ctx.on('session/event', (session, event) => {
    try {
      const id = session && typeof session.id === 'string' ? session.id
        : typeof session === 'string' ? session : undefined
      if (id === undefined) return
      const next = applyTurnEvent(records, id, event)
      if (next !== records) {
        records = next
        prune()
        void persist()
      }
    } catch (error) {
      // Observation must never break session execution.
      log?.warn?.('[dsh-session-overview] failed to record session event: %s', error?.message)
    }
  })

  // ── HTTP routes (same-origin, default auth: required)
  const disposers = []
  try {
    const registerRoute = ctx.webServer.register({
      kind: 'prefix',
      path: '/session-overview',
      handler: async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://local')
          const parts = url.pathname.split('/').filter(Boolean) // ['session-overview', ...]
          if (parts.length === 2 && parts[1] === 'state' && req.method === 'GET') {
            return json(res, 200, { sessions: records })
          }
          if (parts.length === 2 && parts[1] === 'state' && req.method === 'POST') {
            let body
            try {
              body = JSON.parse((await readBody(req)) || '{}')
            } catch {
              return json(res, 400, { error: 'invalid JSON body' })
            }
            if (body === null || typeof body !== 'object' || Array.isArray(body)) {
              return json(res, 400, { error: 'body must be a JSON object' })
            }
            if (body.action !== 'ack') {
              return json(res, 400, { error: "action must be 'ack'" })
            }
            if (typeof body.sessionId !== 'string' || body.sessionId === '' || body.sessionId.length > 512) {
              return json(res, 400, { error: 'sessionId must be a non-empty string' })
            }
            if (body.turn !== undefined && (typeof body.turn !== 'number' || !Number.isInteger(body.turn) || body.turn < 0)) {
              return json(res, 400, { error: 'turn must be a non-negative integer' })
            }
            const { records: next, changed } = acknowledgeOutcome(records, body.sessionId, body.turn)
            if (changed) {
              records = next
              void persist()
            }
            return json(res, 200, { ok: true, changed, record: records[body.sessionId] ?? null })
          }
          return json(res, 404, { error: `no such session-overview route: ${req.method} ${url.pathname}` })
        } catch (error) {
          log?.warn?.('[dsh-session-overview] route error: %s', error?.message)
          try { json(res, 500, { error: 'internal error' }) } catch { /* socket already gone */ }
        }
      },
    })
    disposers.push(registerRoute)
  } catch (error) {
    // No web server on this profile (or a route collision): the host half
    // still records outcomes for when the routes become available.
    log?.warn?.('[dsh-session-overview] web routes unavailable: %s', error?.message)
  }

  log?.info?.('[dsh-session-overview] outcome tracking ready (%d records, %s)', Object.keys(records).length, statePath)

  return () => {
    for (const dispose of disposers) {
      try { dispose() } catch { /* already disposed */ }
    }
  }
}
