import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import {
  listHistory,
  loadHistory,
  saveHistory,
  removeHistory,
  touchHistory,
  evictions,
  maxBytes,
  recentFirst,
} from '../src/history.ts'

const entry = (id: number, size = 1, opened = id) => ({
  id,
  name: 'same.jsonl',
  size,
  opened,
  saved: id,
})

test('history keeps exactly ten files including the incoming version', () => {
  const nine = Array.from({ length: 9 }, (_, i) => entry(i + 1))
  assert.deepEqual(evictions(nine, 1), [])
  assert.deepEqual(evictions([...nine, entry(10)], 1), [1])
  assert.deepEqual(evictions([entry(1, 1, 11), ...nine.slice(1), entry(10)], 1), [2])
})
test('history meets byte budget without evicting for an oversized import', () => {
  const rows = [entry(1, 2), entry(2, 3), entry(3, 4)]
  assert.deepEqual(evictions(rows, maxBytes - 9), [])
  assert.deepEqual(evictions(rows, maxBytes - 8), [1])
  assert.deepEqual(evictions(rows, maxBytes - 6), [2, 1])
  assert.deepEqual(evictions(rows, maxBytes), [3, 2, 1])
  assert.deepEqual(evictions(rows, maxBytes + 1), [])
})
test('equal access times use newest ID first', () => {
  const rows = [entry(1, 1, 5), entry(2, 1, 5)]
  assert.equal([...rows].sort(recentFirst)[0].id, 2)
  assert.deepEqual(evictions(rows, maxBytes - 1), [1])
})

const signal = new AbortController().signal
const file = (text: string) => new File([text], 'same.jsonl')

test('same names retain exact bytes, touching never recreates a deleted version', async () => {
  await removeHistory()
  const original = file('\uFEFF{"id":9007199254740993}\r\n\r\nbad\n')
  assert.equal(await saveHistory(original, signal), 'saved')
  assert.equal(await saveHistory(file('[]'), signal), 'saved')
  const [newer, older] = await listHistory()
  assert.equal(await (await loadHistory(newer)).text(), '[]')
  assert.deepEqual(await (await loadHistory(older)).arrayBuffer(), await original.arrayBuffer())
  const now = Date.now
  try {
    Date.now = () => newer.opened + 1
    await touchHistory(older.id, signal)
    assert.deepEqual((await listHistory())[0], { ...older, opened: newer.opened + 1 })
  } finally {
    Date.now = now
  }
  await removeHistory(older.id)
  await touchHistory(older.id, signal)
  assert.deepEqual(await listHistory(), [newer])
  await assert.rejects(loadHistory(older))
  await removeHistory()
  assert.deepEqual(await listHistory(), [])
  await assert.rejects(loadHistory(newer))
})

test('failure after eviction or during clear leaves both stores intact', async (t) => {
  await removeHistory()
  for (let i = 0; i < 10; i++) assert.equal(await saveHistory(file(String(i)), signal), 'saved')
  const before = await listHistory()
  const add = IDBObjectStore.prototype.add
  t.mock.method(IDBObjectStore.prototype, 'add', function (this: IDBObjectStore, value: unknown) {
    if (this.name === 'contents') throw new DOMException('Full', 'QuotaExceededError')
    return add.call(this, value)
  })
  assert.equal(await saveHistory(file('next'), signal), 'quota')
  const clear = IDBObjectStore.prototype.clear
  t.mock.method(IDBObjectStore.prototype, 'clear', function (this: IDBObjectStore) {
    if (this.name === 'contents') this.transaction.abort()
    return clear.call(this)
  })
  await assert.rejects(removeHistory())
  assert.deepEqual(await listHistory(), before)
  for (const [i, entry] of before.entries())
    assert.equal(await (await loadHistory(entry)).text(), String(9 - i))
})

test('cancelling a queued or active write rolls it back', async (t) => {
  await removeHistory()
  const controller = new AbortController()
  const add = IDBObjectStore.prototype.add
  t.mock.method(IDBObjectStore.prototype, 'add', function (this: IDBObjectStore, value: unknown) {
    const result = add.call(this, value)
    controller.abort()
    return result
  })
  assert.equal(await saveHistory(file('active'), controller.signal), 'cancelled')
  assert.equal(await saveHistory(file('queued'), controller.signal), 'cancelled')
  assert.deepEqual(await listHistory(), [])
})
