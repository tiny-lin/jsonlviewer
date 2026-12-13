import { test, expect, type Page } from '@playwright/test'
import { writeFile, unlink } from 'node:fs/promises'

const openFile = (page: Page, text: string, name = 'demo.jsonl') =>
  page
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
const closeFile = (page: Page) => page.getByLabel('Close file').click()
const saved = (page: Page) =>
  expect(page.getByTestId('history-status')).toHaveText('Saved in this browser')
const rows = (page: Page) => page.locator('.history-open')

async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const get = <T>(request: IDBRequest<T>) =>
      new Promise<T>((ok, fail) => {
        request.onsuccess = () => ok(request.result)
        request.onerror = () => fail(request.error)
      })
    const db = await get(indexedDB.open('jsonl-reviewer-history'))
    try {
      const tx = db.transaction(['entries', 'contents'])
      const [entries, blobs] = await Promise.all([
        get(tx.objectStore('entries').getAll()),
        get(tx.objectStore('contents').getAll()),
      ])
      const bytes = await Promise.all(
        blobs.map(async (b) => Array.from(new Uint8Array(await b.arrayBuffer()))),
      )
      return { entries, bytes }
    } finally {
      db.close()
    }
  })
}

test('reopen exact disk snapshot after reload and removal, offline', async ({
  page,
  context,
}, info) => {
  const original = '\ufeff{"name":"树"}\r\n\r\nwrong\r\n  {"id":9007199254740993,"name":"needle"}  '
  const path = info.outputPath('input.jsonl')
  await writeFile(path, original)
  await page.goto('/')
  await expect(page.getByRole('switch')).toBeChecked()
  await page.locator('input[type=file]').setInputFiles(path)
  await saved(page)
  await page.getByPlaceholder('Search records…').fill('needle')
  await page.reload()
  await expect(rows(page)).toHaveCount(1)
  await page.close()
  await unlink(path)
  const next = await context.newPage()
  await next.goto('/')
  await expect(rows(next)).toHaveCount(1)
  await next.evaluate(() => document.fonts.ready)
  const traffic: string[] = []
  next.on('request', (r) => {
    if (!r.url().startsWith('blob:')) traffic.push(r.url())
  })
  await context.setOffline(true)
  await rows(next).click()
  await expect(next.getByText('2 invalid')).toBeVisible()
  await expect(next.locator('.tree')).toContainText('树')
  await expect(next.getByPlaceholder('Search records…')).toHaveValue('')
  await next.getByPlaceholder('Search records…').fill('needle')
  await expect(next.locator('.record b')).toHaveText('#4')
  await next.getByText('Raw', { exact: true }).click()
  expect(await next.locator('.raw').textContent()).toBe(original.split('\r\n')[3])
  await next.getByText('Continuous').click()
  await expect(next.locator('.entry')).toHaveCount(1)
  await closeFile(next)
  await expect(rows(next)).toHaveCount(1)
  const { entries, bytes } = await snapshot(next)
  expect(bytes).toEqual([[...Buffer.from(original)]])
  expect(JSON.stringify(entries)).not.toContain('needle')
  expect(traffic).toEqual([])
})

test('separate versions, access order, delete, cancel and clear', async ({ page }, info) => {
  await page.goto('/')
  for (const text of ['{"x":1}', '{"x":2}']) {
    await openFile(page, text)
    await saved(page)
    await closeFile(page)
  }
  await expect(rows(page)).toHaveCount(2)
  const before = await snapshot(page)
  await rows(page).last().click()
  await expect(page.locator('.tree')).toContainText('1')
  await closeFile(page)
  await expect
    .poll(async () => (await snapshot(page)).entries[0].opened)
    .toBeGreaterThan(before.entries[1].opened)
  await rows(page).first().click()
  await expect(page.locator('.tree')).toContainText('1')
  await closeFile(page)
  await page.locator('#history').screenshot({ path: info.outputPath('history.png') })
  await page.getByRole('switch').click()
  const frozen = await snapshot(page)
  await rows(page).last().click()
  await expect(page.locator('.tree')).toContainText('2')
  await closeFile(page)
  expect(await snapshot(page)).toEqual(frozen)
  await page.getByLabel('Remove demo.jsonl').first().click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(rows(page)).toHaveCount(1)
  expect((await snapshot(page)).bytes).toEqual([[...Buffer.from('{"x":2}')]])
  await page.getByText('Clear all').click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(rows(page)).toHaveCount(1)
  await page.getByText('Clear all').click()
  await page.getByText('Clear history', { exact: true }).click()
  await expect(rows(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('switch')).not.toBeChecked()
  expect(await snapshot(page)).toEqual({ entries: [], bytes: [] })
})

test('privacy and file sources, opt out across reload and tabs', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByRole('switch')).toBeChecked()
  await page.getByText('Try demo').click()
  await closeFile(page)
  await page.getByText('Paste text').click()
  await page.getByLabel('JSONL', { exact: true }).fill('{"secret":true}')
  await page.getByText('Open text').click()
  await closeFile(page)
  await openFile(page, '')
  await expect(page.getByRole('alert')).toContainText('Empty file')
  await page.getByRole('switch').click()
  await page.reload()
  await expect(page.getByRole('switch')).not.toBeChecked()
  await page.evaluate(() => document.fonts.ready)
  const traffic: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('blob:')) traffic.push(r.url())
  })
  await context.setOffline(true)
  await openFile(page, '{"sensitive":true}', 'sensitive.jsonl')
  await page.getByPlaceholder('Search records…').fill('sensitive')
  await expect(page.locator('.feedback')).toContainText('1 matches')
  await page.getByRole('switch').click()
  await closeFile(page)
  await expect(rows(page)).toHaveCount(0)
  expect(await snapshot(page)).toEqual({ entries: [], bytes: [] })
  await openFile(page, '{"real":true}')
  await saved(page)
  await closeFile(page)
  expect((await snapshot(page)).bytes).toEqual([[...Buffer.from('{"real":true}')]])
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href])),
  ).not.toMatch(/sensitive|secret|demo.jsonl/)
  expect(traffic).toEqual([])
  await context.setOffline(false)
  const other = await context.newPage()
  await other.goto('/')
  await other.getByRole('switch').click()
  await expect(page.getByRole('switch')).not.toBeChecked()
})

test('mobile history supports keyboard navigation and wide names', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByTitle('中文').click()
  const dt = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['{"test":42}'], 'long'.repeat(32) + '.jsonl'))
    return transfer
  })
  await page.dispatchEvent('.hero', 'drop', { dataTransfer: dt })
  await expect(page.getByTestId('history-status')).toHaveText('已保存到当前浏览器')
  await page.getByLabel('关闭文件').click()
  await rows(page).focus()
  await page.locator('#history').screenshot({ path: info.outputPath('mobile-history.png') })
  for (const [width, height] of [
    [375, 812],
    [430, 932],
    [768, 1024],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await page.keyboard.press('Enter')
  await expect(page.locator('.tree')).toContainText('42')
  await page.getByRole('switch').press('Space')
  await expect(page.getByRole('switch')).not.toBeChecked()
})

test('storage and preference denial still allow reading', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new DOMException('Denied', 'SecurityError')
      },
    })
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Denied', 'SecurityError')
      },
    })
  })
  await page.goto('/')
  await expect(page.getByRole('switch')).not.toBeChecked()
  await expect(page.getByText(/Preferences unavailable/)).toBeVisible()
  await expect(page.getByText(/Browser storage unavailable/)).toBeVisible()
  await openFile(page, '{"readable":true}')
  await expect(page.locator('.tree')).toContainText('readable')
})

test('quota failure preserves old content and points to management', async ({ page }) => {
  await page.goto('/')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Storage.overrideQuotaForOrigin', {
    origin: new URL(page.url()).origin,
    quotaSize: 1024 * 1024,
  })
  await openFile(page, '{}')
  await saved(page)
  const before = await snapshot(page)
  await openFile(page, (JSON.stringify({ key: 'a'.repeat(512) }) + '\n').repeat(8000))
  await expect(page.getByTestId('history-status')).toContainText('Free up browser storage')
  await expect(page.locator('.tree')).toContainText('key')
  await page.getByText('Manage history').click()
  await expect(page.locator('#history')).toBeFocused()
  expect(await snapshot(page)).toEqual(before)
})

test('switch off and clear both cancel outstanding saves', async ({ page }) => {
  await page.goto('/')
  await openFile(page, '{}')
  await saved(page)
  await page.evaluate(() => {
    File.prototype.stream = () => new ReadableStream()
  })
  await openFile(page, '[1]')
  await expect(page.getByTestId('history-status')).toContainText('Saving')
  await page.getByRole('switch').click()
  await expect(page.getByTestId('history-status')).toHaveText('Save cancelled')
  await page.getByRole('switch').click()
  await openFile(page, '[2]')
  await expect(page.getByTestId('history-status')).toContainText('Saving')
  await closeFile(page)
  await page.getByText('Clear all').click()
  await page.getByText('Clear history', { exact: true }).click()
  await expect(page.getByText(/No saved files/)).toBeVisible()
  expect(await snapshot(page)).toEqual({ entries: [], bytes: [] })
})

test('late history read cannot replace a newer open', async ({ page }) => {
  await page.goto('/')
  await openFile(page, '{"old":true}')
  await saved(page)
  await closeFile(page)
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function () {
      Blob.prototype.arrayBuffer = read
      await new Promise<void>((resolve) =>
        window.addEventListener('resume-probe', () => resolve(), { once: true }),
      )
      return read.call(this)
    }
  })
  await rows(page).click()
  await page.waitForFunction(() => !Blob.prototype.arrayBuffer.toString().includes('resume-probe'))
  await openFile(page, '{"newer":true}')
  await saved(page)
  await page.evaluate(() => window.dispatchEvent(new Event('resume-probe')))
  await expect(page.locator('.tree')).toContainText('newer')
  await closeFile(page)
  await expect(rows(page)).toHaveCount(2)
})

test('missing copy can be removed and failed deletion retried', async ({ page }) => {
  await page.goto('/')
  await openFile(page, '{}')
  await saved(page)
  await closeFile(page)
  await expect(rows(page)).toHaveCount(1)
  await page.evaluate(
    () =>
      new Promise<void>((ok, fail) => {
        const db = indexedDB.open('jsonl-reviewer-history')
        db.onsuccess = () => {
          const tx = db.result.transaction('contents', 'readwrite')
          tx.objectStore('contents').clear()
          tx.oncomplete = () => {
            db.result.close()
            ok()
          }
          tx.onabort = () => fail(tx.error)
        }
      }),
  )
  await rows(page).click()
  await expect(page.getByRole('alert')).toContainText('Copy unavailable')
  await page.getByLabel('Dismiss').click()
  await page.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete
    IDBObjectStore.prototype.delete = function (key) {
      IDBObjectStore.prototype.delete = remove
      const result = remove.call(this, key)
      this.transaction.abort()
      return result
    }
  })
  await page.getByLabel('Remove demo.jsonl').click()
  const confirm = page.getByRole('button', { name: 'Remove', exact: true })
  await confirm.click()
  await expect(page.getByRole('alert')).toContainText('Could not remove files')
  expect((await snapshot(page)).entries).toHaveLength(1)
  await confirm.click()
  await expect(rows(page)).toHaveCount(0)
  expect(await snapshot(page)).toEqual({ entries: [], bytes: [] })
})

test('a failed preference write still disables saving immediately', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Denied', 'SecurityError')
    }
  })
  await page.getByRole('switch').click()
  await expect(page.getByRole('switch')).not.toBeChecked()
  await expect(page.getByText(/Preferences unavailable/)).toBeVisible()
  await openFile(page, '42')
  await expect(page.getByTestId('history-status')).toContainText('Not saved')
  expect(await snapshot(page)).toEqual({ entries: [], bytes: [] })
})
