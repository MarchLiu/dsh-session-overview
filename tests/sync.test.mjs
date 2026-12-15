import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * client.js cannot import (it is a plain script evaluated by the DSH client
 * module loader), so the shared derivation logic lives canonically in
 * lib/session-derive.mjs and is embedded verbatim in client.js. This test is
 * the contract that keeps both copies identical.
 */
test('client.js embeds lib/session-derive.mjs verbatim', () => {
  const lib = readFileSync(join(root, 'lib/session-derive.mjs'), 'utf8')
  let canonical = lib.replace(/^\/\*\*[\s\S]*?\*\/\s*/, '')
  canonical = canonical.replace(/^export function /gm, 'function ')
  const expected = canonical.trimEnd().split('\n').map((line) => (line ? `    ${line}` : line)).join('\n')

  const client = readFileSync(join(root, 'client.js'), 'utf8')
  const begin = client.indexOf('// ==SHARED-LOGIC-BEGIN==')
  const end = client.indexOf('// ==SHARED-LOGIC-END==')
  assert.notEqual(begin, -1, 'shared-logic begin marker missing in client.js')
  assert.notEqual(end, -1, 'shared-logic end marker missing in client.js')
  assert.ok(end > begin, 'shared-logic markers out of order')
  const embedded = client.slice(begin, end)
  assert.ok(
    embedded.includes(expected),
    'client.js shared-logic block diverged from lib/session-derive.mjs — re-embed the canonical copy',
  )
})

test('both files pass node syntax check structurally (no import/export in client)', () => {
  const client = readFileSync(join(root, 'client.js'), 'utf8')
  assert.equal(/^\s*import\s/m.test(client), false, 'client.js must not use ESM imports')
  assert.equal(/^\s*export\s/m.test(client), false, 'client.js must not use ESM exports')
})
