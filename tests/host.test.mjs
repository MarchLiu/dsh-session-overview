import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'

import { apply } from '../index.js'

/** Minimal cordis-like host context: events + logger + optional webServer. */
function hostContext({ withServer = false } = {}) {
  const listeners = new Map()
  const routes = []
  const ctx = {
    logger: { warn() {}, info() {} },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(listener)
      return () => listeners.get(event)?.delete(listener)
    },
    emit(event, session, payload) {
      for (const listener of listeners.get(event) ?? []) listener(session, payload)
    },
  }
  if (withServer) {
    ctx.webServer = {
      register(route) {
        routes.push(route)
        return () => {
          const index = routes.indexOf(route)
          if (index >= 0) routes.splice(index, 1)
        }
      },
    }
  }
  return { ctx, routes }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

function tempStateDir() {
  return mkdtempSync(join(tmpdir(), 'sd-host-'))
}

function readState(dir) {
  return JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
}

test('host records turn outcomes and persists them atomically', async () => {
  const dir = tempStateDir()
  const { ctx } = hostContext()
  const dispose = apply(ctx, { stateDir: dir })

  ctx.emit('session/event', { id: 's1' }, { type: 'turn/start', seq: 1, data: { turn: 1 } })
  ctx.emit('session/event', { id: 's1' }, { type: 'turn/end', seq: 2, data: { turn: 1, reason: { kind: 'interrupted' } } })
  ctx.emit('session/event', { id: 's2' }, { type: 'turn/start', seq: 1, data: { turn: 1 } })
  ctx.emit('session/event', { id: 's2' }, { type: 'turn/end', seq: 2, data: { turn: 1, reason: { kind: 'error', error: { message: 'x', code: 'SERVER' } } } })
  ctx.emit('session/event', { id: 's3' }, { type: 'turn/end', seq: 2, data: { turn: 1, reason: { kind: 'completed' } } })
  await flush()

  const state = readState(dir)
  assert.equal(state.sessions.s1.kind, 'interrupted')
  assert.equal(state.sessions.s1.unread, true)
  assert.equal(state.sessions.s2.kind, 'failed')
  assert.equal(state.sessions.s2.unread, true)
  assert.equal(state.sessions.s3.kind, 'completed')
  assert.equal(state.sessions.s3.unread, undefined)
  // atomic write: no temp files left behind
  assert.deepEqual(readdirSync(dir).filter((f) => f.includes('.tmp')), [])
  dispose()
})

test('host reload round-trips state and survives a corrupted file', async () => {
  const dir = tempStateDir()
  const first = hostContext()
  const dispose1 = apply(first.ctx, { stateDir: dir })
  first.ctx.emit('session/event', { id: 's1' }, { type: 'turn/end', seq: 2, data: { turn: 1, reason: { kind: 'interrupted' } } })
  await flush()
  dispose1()

  // reload: record survives "restart"
  const second = hostContext()
  const dispose2 = apply(second.ctx, { stateDir: dir })
  assert.equal(existsSync(join(dir, 'state.json')), true)
  dispose2()

  // corrupt the file: startup must not throw, corrupt file is quarantined
  writeFileSync(join(dir, 'state.json'), '{not json at all')
  const third = hostContext()
  let dispose3
  assert.doesNotThrow(() => { dispose3 = apply(third.ctx, { stateDir: dir }) })
  assert.equal(readdirSync(dir).some((f) => f.startsWith('state.json.corrupt-')), true)
  dispose3()
})

test('routes: GET returns sessions, POST ack validates and clears unread', async () => {
  const dir = tempStateDir()
  const { ctx, routes } = hostContext({ withServer: true })
  const dispose = apply(ctx, { stateDir: dir })
  assert.equal(routes.length, 1)
  const route = routes[0]
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, '/session-overview')

  // drive the route handler over a real socket for a faithful readback
  const server = createServer((req, res) => { void route.handler(req, res) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const call = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  ctx.emit('session/event', { id: 's1' }, { type: 'turn/end', seq: 2, data: { turn: 1, reason: { kind: 'interrupted' } } })
  await flush()

  const got = await call('GET', '/session-overview/state')
  assert.equal(got.status, 200)
  assert.equal(got.body.sessions.s1.kind, 'interrupted')
  assert.equal(got.body.sessions.s1.unread, true)

  // validation failures
  for (const bad of [
    ['POST', '/session-overview/state', null],
    ['POST', '/session-overview/state', { action: 'nuke' }],
    ['POST', '/session-overview/state', { action: 'ack' }],
    ['POST', '/session-overview/state', { action: 'ack', sessionId: '' }],
    ['POST', '/session-overview/state', { action: 'ack', sessionId: 's1', turn: -1 }],
    ['POST', '/session-overview/state', { action: 'ack', sessionId: 's1', turn: 1.5 }],
  ]) {
    const result = await call(...bad)
    assert.equal(result.status, 400, `expected 400 for ${JSON.stringify(bad[2])}, got ${result.status}`)
  }
  const badJson = await fetch(`http://127.0.0.1:${port}/session-overview/state`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops',
  })
  assert.equal(badJson.status, 400)

  // a valid ack clears the unread flag and persists it
  const acked = await call('POST', '/session-overview/state', { action: 'ack', sessionId: 's1', turn: 1 })
  assert.equal(acked.status, 200)
  assert.equal(acked.body.changed, true)
  await flush()
  assert.equal(readState(dir).sessions.s1.unread, false)

  // ack of an unknown session creates the tombstone
  const tombstone = await call('POST', '/session-overview/state', { action: 'ack', sessionId: 'ghost' })
  assert.equal(tombstone.status, 200)
  assert.equal(tombstone.body.record.kind, 'interrupted')
  assert.equal(tombstone.body.record.unread, false)

  // unknown route shape
  const missing = await call('GET', '/session-overview/nope')
  assert.equal(missing.status, 404)

  server.close()
  dispose()
  assert.equal(routes.length, 0) // dispose unregisters the route
})

test('ack of a running record converts it to interrupted unread false', async () => {
  const dir = tempStateDir()
  const { ctx, routes } = hostContext({ withServer: true })
  const dispose = apply(ctx, { stateDir: dir })
  const route = routes[0]

  ctx.emit('session/event', { id: 's1' }, { type: 'turn/start', seq: 1, data: { turn: 2 } })
  await flush()

  const responses = []
  const req = { url: '/session-overview/state', method: 'POST', on(event, cb) { if (event === 'end') cb(); return this } }
  // craft a fake req/res pair to exercise the handler without a socket
  const chunks = []
  const res = {
    writeHead(status) { this.status = status },
    end(body) { chunks.push(body) },
  }
  // simpler: directly invoke ack path through a real server as above
  const server = createServer((rq, rs) => { void route.handler(rq, rs) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const response = await fetch(`http://127.0.0.1:${port}/session-overview/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'ack', sessionId: 's1', turn: 2 }),
  })
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.record.kind, 'interrupted')
  assert.equal(body.record.unread, false)
  server.close()
  dispose()
  void req; void res; void chunks; void responses
})

test('host applies without a webServer registration failing the plugin', async () => {
  const dir = tempStateDir()
  const { ctx } = hostContext({ withServer: false })
  // no webServer service at all — register would throw; apply must tolerate
  let dispose
  assert.doesNotThrow(() => { dispose = apply(ctx, { stateDir: dir }) })
  ctx.emit('session/event', { id: 's1' }, { type: 'turn/end', seq: 1, data: { turn: 1, reason: { kind: 'error' } } })
  await flush()
  assert.equal(readState(dir).sessions.s1.kind, 'failed')
  dispose()
})

test('event observer failures never propagate into session execution', async () => {
  const dir = tempStateDir()
  const { ctx } = hostContext()
  const dispose = apply(ctx, { stateDir: dir })
  // malformed events must be swallowed
  assert.doesNotThrow(() => {
    ctx.emit('session/event', null, null)
    ctx.emit('session/event', { id: 's1' }, undefined)
    ctx.emit('session/event', { id: 's1' }, { type: 'turn/end' })
  })
  dispose()
})
