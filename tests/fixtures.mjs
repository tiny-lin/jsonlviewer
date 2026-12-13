import assert from 'node:assert/strict'
import { join } from 'node:path'
import { open, writeFile } from 'node:fs/promises'

export function record(n) {
  const text = JSON.stringify({
    id: n,
    kind: 'common',
    message: n === 1000000 ? 'final-only' : 'entry-' + n,
    body: '',
  })
  return text.slice(0, -2) + 'x'.repeat(999 - text.length) + '"}'
}

export async function fixtures(dir) {
  const large = join(dir, 'million.jsonl'),
    mixed = join(dir, 'mixed.ndjson')
  const out = await open(large, 'wx')
  try {
    for (let start = 1; start <= 1_000_000; start += 1000) {
      const lines = []
      for (let i = start; i < start + 1000; i++) lines.push(record(i))
      await out.writeFile(lines.join('\n') + '\n')
    }
    assert.equal((await out.stat()).size, 1_000_000_000)
  } finally {
    await out.close()
  }
  // Force a multibyte character across a 64 KiB page boundary.
  const long = JSON.stringify({
    text: 'x'.repeat(65526) + '中' + 'y'.repeat(2 * 1024 * 1024),
  })
  assert.equal(long.indexOf('中'), 65535)
  await writeFile(
    mixed,
    [
      long,
      '',
      '{bad',
      '{"text":"继续阅读"}',
      JSON.stringify('a'.repeat(3_000_000)),
      '{"text":"tail-ok"}',
    ].join('\r\n'),
    { flag: 'wx' },
  )
  return { large, mixed }
}
