import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { fixtures, record } from './fixtures.mjs'

const dir = await mkdtemp(join(os.tmpdir(), 'jsonl-bench-'))
let browser, server, timer, page
const historyMode = process.env.HISTORY_MODE ?? 'on'
assert.ok(['on', 'off', 'limited'].includes(historyMode))
const metrics = { historyMode }
const clock = () => Math.round(performance.now())
function measure(key, start) {
  metrics[key] = clock() - start
  console.log(key, metrics[key], 'ms')
}
try {
  const { large, mixed } = await fixtures(dir)
  server = await preview({
    preview: { host: '127.0.0.1', port: 4184, open: false },
  })
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
  })
  page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
  })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(server.resolvedUrls.local[0])
  await page.getByText('Try demo').waitFor()
  if (historyMode === 'off') await page.getByRole('switch').click()
  if (historyMode === 'limited') {
    const session = await page.context().newCDPSession(page)
    metrics.quotaOverride = 16 * 1024 * 1024
    await session.send('Storage.overrideQuotaForOrigin', {
      origin: new URL(page.url()).origin,
      quotaSize: metrics.quotaOverride,
    })
  }
  metrics.quota = await page.evaluate(
    async () => (await navigator.storage.estimate()).quota,
  )
  console.log({ historyMode, quota: metrics.quota })
  console.log(
    os.platform(),
    os.release(),
    os.cpus()[0].model,
    os.totalmem() / 2 ** 30,
    'GiB',
    browser.version(),
  )

  // Sample only the renderer processes belonging to this isolated browser.
  const cdp = await browser.newBrowserCDPSession()
  let peak = 0,
    samples = 0,
    busy = false
  async function sample() {
    if (busy) return
    busy = true
    try {
      const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
      const pids = processInfo
        .filter((p) => p.type === 'renderer')
        .map((p) => p.id)
      if (!pids.length) return
      const rss = execFileSync('ps', ['-o', 'rss=', '-p', pids.join(',')], {
        encoding: 'utf8',
      })
      const mib =
        rss
          .trim()
          .split(/\s+/)
          .reduce((v, s) => v + Number(s), 0) / 1024
      peak = Math.max(peak, mib)
      samples++
    } finally {
      busy = false
    }
  }
  await sample()
  metrics.initialRendererRSSMiB = Math.round(peak)
  timer = setInterval(() => sample().catch((e) => errors.push(e.message)), 100)
  const choose = (path) => page.locator('input[type=file]').setInputFiles(path)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const stats = page.getByTestId('stats')
  const input = page.getByPlaceholder('Search records…')
  const jump = page.getByLabel('Go to line')
  const textIs = async (selector, text, timeout = 30000) =>
    page.waitForFunction(
      ([s, t]) => document.querySelector(s)?.textContent.trim() === t,
      [selector, text],
      { timeout },
    )
  const begin = clock()
  await choose(large)
  await page.locator('.record').nth(1).click()
  await page.locator('.tree').getByText('"entry-2"', { exact: true }).waitFor()
  measure('selectSecond', begin)
  await button('Continuous').click()
  await page.locator('.entry').first().waitFor()
  assert.match(await stats.innerText(), /Indexing/)
  await button('Split').click()
  assert.match(await stats.innerText(), /Indexing/)
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid=stats]')
        ?.textContent.startsWith('1,000,000 lines'),
    null,
    { timeout: 60000 },
  )
  measure('index', begin)
  metrics.indexPeakRendererRSSMiB = Math.round(peak)
  await page.waitForFunction(
    () =>
      !document
        .querySelector('[data-testid=history-status]')
        ?.textContent.includes('Saving'),
    null,
    { timeout: 60000 },
  )
  const state = await page.getByTestId('history-status').innerText()
  console.log('History:', state)
  assert.match(
    state,
    {
      on: /Saved in this browser/,
      off: /Auto-save was off/,
      limited: /Free up browser storage/,
    }[historyMode],
  )
  await button('Raw').click()
  for (const n of [1, 500000, 1000000]) {
    const now = clock()
    await jump.fill(String(n))
    await jump.press('Enter')
    await textIs('.detail-scroll .raw', record(n))
    await page.locator('.record[aria-current=true]').waitFor()
    assert.equal(
      await page.locator('.record[aria-current=true] b').textContent(),
      '#' + n,
    )
    measure('jump' + n, now)
  }
  const search = async (word, count, key) => {
    const now = clock()
    await input.fill(word)
    await textIs('.feedback span', count + ' matches', 60000)
    measure(key, now)
  }
  await search('final-only', '1', 'lastSearch')
  await textIs('.record b', '#1000000')
  await page
    .locator('.record mark')
    .getByText('final-only', { exact: true })
    .waitFor()
  await input.fill('common')
  await page.waitForFunction(() =>
    /Searching \d+% [1-9]/.test(
      document.querySelector('.feedback')?.innerText || '',
    ),
  )
  const cancel = clock()
  await button('Cancel').click()
  await page.locator('.feedback').waitFor({ state: 'detached' })
  assert.equal(await input.inputValue(), '')
  await textIs('.record[aria-current=true] b', '#1000000')
  measure('cancel', cancel)
  await page.getByLabel('Search field').selectOption({ label: 'kind' })
  await search('common', '1,000,000', 'allFieldSearch')
  await textIs('.record[aria-current=true] b', '#1000000')
  await choose(mixed)
  await page.getByText('2 oversized', { exact: true }).waitFor()
  await page.getByText('2 invalid', { exact: true }).waitFor()
  await page.getByText('Long line · paged raw text only').waitFor()
  const first = await page.locator('.raw').textContent()
  assert.ok(first.endsWith('中'))
  await button('→').click()
  await page.waitForFunction(() =>
    document.querySelector('.raw')?.textContent.startsWith('y'),
  )
  const second = await page.locator('.raw').textContent()
  const combined = first + second
  assert.equal(Buffer.byteLength(combined), 2 * 65536)
  assert.ok(
    combined === '{"text":"' + 'x'.repeat(65526) + '中' + 'y'.repeat(65534),
  )
  await input.fill('tail-ok')
  await textIs('.record b', '#6')
  assert.match(
    await page.locator('.feedback').innerText(),
    /1 matches · skipped 2/,
  )
  await button('Clear').click()
  await page.locator('.record').nth(3).click()
  await page
    .locator('.tree')
    .getByText(/继续阅读/)
    .waitFor()
  console.log('Oversized and invalid rows passed')
  // Search before the index is complete. A pending scan is not a zero result.
  const concurrent = clock()
  await choose(large)
  await page.locator('.record').first().waitFor()
  await input.fill('final-only')
  await page.waitForFunction(() =>
    document.querySelector('.feedback')?.innerText.includes('Searching'),
  )
  assert.match(await stats.innerText(), /Indexing/)
  assert.doesNotMatch(await page.locator('.feedback').innerText(), /No matches/)
  await textIs('.feedback span', '1 matches')
  await textIs('.record b', '#1000000')
  await page.waitForFunction(() =>
    document
      .querySelector('[data-testid=stats]')
      ?.textContent.startsWith('1,000,000 lines'),
  )
  measure('concurrentIndexAndSearch', concurrent)

  // Abandon two live workers, then verify the smaller file owns all results.
  await button('Close file').click()
  await choose(large)
  await input.fill('common')
  await page.waitForFunction(() =>
    /Searching \d+% [1-9]/.test(
      document.querySelector('.feedback')?.innerText || '',
    ),
  )
  assert.match(await stats.innerText(), /Indexing/)
  await choose(mixed)
  await page.getByText('2 invalid', { exact: true }).waitFor()
  await page.locator('.record').last().click()
  await page
    .locator('.tree')
    .getByText(/tail-ok/)
    .waitFor()
  assert.equal(await page.locator('.record').count(), 6)
  assert.equal(await input.inputValue(), '')
  assert.equal(await page.locator('.feedback').count(), 0)
  clearInterval(timer)
  metrics.peakRendererRSSMiB = Math.round(peak)
  metrics.samples = samples
  assert.ok(samples > 5)
  if (historyMode === 'on') {
    await button('Close file').click()
    await page
      .locator('.history-open')
      .filter({ hasText: 'million.jsonl' })
      .first()
      .click()
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid=stats]')
          ?.textContent.startsWith('1,000,000 lines'),
      null,
      { timeout: 60000 },
    )
    await button('Raw').click()
    await jump.fill('1000000')
    await jump.press('Enter')
    await textIs('.detail-scroll .raw', record(1000000))
    console.log('Reopened 1 GB copy and verified final row')
  }
  assert.deepEqual(errors, [])
  console.log('PASS', metrics)
} catch (e) {
  if (page)
    console.error(
      (
        await page
          .locator('body')
          .innerText({ timeout: 2000 })
          .catch(() => '')
      ).slice(0, 420),
    )
  throw e
} finally {
  clearInterval(timer)
  await browser?.close()
  await server?.close()
  await rm(dir, { recursive: true, force: true })
}
