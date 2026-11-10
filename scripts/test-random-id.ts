import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { webcrypto } from 'node:crypto'
import { randomUUID } from '../src/utils/randomId.ts'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function withCrypto(value: Crypto | undefined, run: () => void) {
  const original = globalThis.crypto
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value })
  try {
    run()
  } finally {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: original })
  }
}

function assertUnique(take: () => string) {
  const ids = new Set<string>()
  for (let i = 0; i < 1000; i++) {
    const id = take()
    assert.match(id, UUID_V4)
    ids.add(id)
  }
  assert.equal(ids.size, 1000)
}

test('randomUUID stays usable without crypto.randomUUID', { concurrency: false }, async (t) => {
  const native = globalThis.crypto

  await t.test('uses crypto.randomUUID when the browser provides it', () => {
    const marker = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const host = {
      getRandomValues: native.getRandomValues.bind(native),
      randomUUID() {
        if (this !== host) throw new TypeError('Illegal invocation')
        return marker
      },
    }
    withCrypto(host as Crypto, () => {
      assert.equal(randomUUID(), marker)
    })
  })

  await t.test('falls back when randomUUID is missing, the same way older Chromium throws', () => {
    withCrypto({ getRandomValues: native.getRandomValues.bind(native) } as Crypto, () => {
      assert.equal(typeof globalThis.crypto.randomUUID, 'undefined')
      assert.throws(() => globalThis.crypto.randomUUID(), /not a function/)
      assertUnique(() => randomUUID())
    })
  })

  await t.test('falls back when randomUUID exists but throws', () => {
    withCrypto({
      getRandomValues: native.getRandomValues.bind(native),
      randomUUID() {
        throw new TypeError('crypto.randomUUID is not a function')
      },
    } as Crypto, () => {
      assertUnique(() => randomUUID())
    })
  })

  await t.test('falls back to Math.random when crypto itself is missing', () => {
    withCrypto(undefined, () => {
      assert.equal(globalThis.crypto, undefined)
      assertUnique(() => randomUUID())
    })
  })
})

test('client sources do not call crypto.randomUUID()', () => {
  const hits: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(vue|ts|js|mjs)$/.test(entry.name) && fs.readFileSync(full, 'utf8').includes('crypto.randomUUID(')) {
        hits.push(full)
      }
    }
  }
  walk('src')
  assert.deepEqual(hits, [])
})
