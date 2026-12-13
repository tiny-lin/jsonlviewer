import { test, expect, type Page } from '@playwright/test'
const open = (page: Page, data: string) =>
  page.locator('input[type=file]').setInputFiles({
    name: 'private.jsonl',
    mimeType: 'text/plain',
    buffer: Buffer.from(data),
  })
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
})
test('demo and layout', async ({ page }, info) => {
  await page.screenshot({ path: info.outputPath('home.png') })
  await page.getByText('Try demo').click()
  await expect(page.locator('.tree')).toContainText('Monterey')
  await page.screenshot({ path: info.outputPath('reader.png') })
  await page.getByTitle('Preview fields').click()
  await page.getByText('+ camera.lens', { exact: true }).click()
  await page.getByText('Apply').click()
  await expect(page.locator('.record').first()).toContainText('35mm')
  await page.getByText('Continuous').click()
  await page.getByText('Collapse all').click()
  await expect(page.locator('.tree')).toHaveCount(0)
  await page.locator('.entry-head').first().click()
  await expect(page.locator('.tree')).toHaveCount(1)
  await page.getByLabel('Close file').click()
  await expect(page.getByText('Try demo')).toBeVisible()
})
test('expand and collapse nested fields in both layouts', async ({
  page,
}, info) => {
  const make = (tail: string) =>
    JSON.stringify({ data: [{ nested: { text: tail } }] })
  await open(page, [make('deep one'), make('deep two')].join('\n'))
  const expand = page.getByRole('button', { name: 'Expand all' })
  const collapse = page.getByRole('button', { name: 'Collapse all' })
  for (const mode of ['Tree', 'Readable']) {
    await page.getByText(mode, { exact: true }).click()
    const view = page.locator(mode === 'Tree' ? '.tree' : '.readable')
    await expand.click()
    await expect(view).toContainText('deep one')
    await expect(view.locator('.node-head[aria-expanded=false]')).toHaveCount(0)
    await view.locator('.node-head').last().click()
    await expect(view).not.toContainText('deep one')
    await expand.click()
    await expect(view).toContainText('deep one')
    await collapse.click()
    await expect(view.locator('.node-head')).toHaveCount(1)
    await expect(view.locator('.node-head')).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  }
  await page.locator('.record').last().click()
  await expect(page.locator('.node-head').first()).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await page.getByText('Raw', { exact: true }).click()
  await expect(expand).toHaveCount(0)
  await page.getByText('Readable', { exact: true }).click()
  await page.getByText('Continuous').click()
  await collapse.click()
  await expect(page.locator('.entry-head[aria-expanded=false]')).toHaveCount(2)
  await expand.click()
  await expect(page.locator('.rich')).toHaveText(['deep one', 'deep two'])
  const gap = await page
    .locator('.entry')
    .evaluateAll(
      ([first, second]) =>
        second.getBoundingClientRect().top -
        first.getBoundingClientRect().bottom,
    )
  expect(Math.abs(gap)).toBeLessThan(1)
  await page.screenshot({ path: info.outputPath('expanded.png') })
})
test('expand reaches beyond the default array and text excerpts', async ({
  page,
}) => {
  const items = Array.from({ length: 101 }, (_, i) => i)
  await open(
    page,
    JSON.stringify({ items, details: 'x'.repeat(12001) + 'tail-text' }),
  )
  await page.getByText('Readable', { exact: true }).click()
  await expect(page.locator('.readable')).not.toContainText('tail-text')
  await page.getByText('Expand all', { exact: true }).click()
  await expect(page.locator('.readable')).toContainText('tail-text')
  await expect(page.locator('.readable .number')).toHaveCount(101)
  await expect(page.getByText('Show more')).toHaveCount(0)
})
test('offline input, search, navigation, copy and replacement', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const traffic: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('blob:')) traffic.push(r.url())
  })
  await context.setOffline(true)
  const raw = '  {"id":9007199254740993, "msg":"privateTEST"} '
  await open(
    page,
    [
      '{}',
      'oops',
      '{"msg":"privateTEST"}',
      '[]',
      '{"title":"privateTEST"}',
      raw,
    ].join('\r\n'),
  )
  await expect(page.getByText('1 invalid')).toBeVisible()
  const input = page.getByPlaceholder('Search records…')
  await input.fill('nothing')
  await input.fill('privatetest')
  await expect(page.locator('.record')).toHaveCount(3)
  await page.getByLabel('Search field').selectOption({ label: 'msg' })
  await expect(page.locator('.record')).toHaveCount(2)
  await page.locator('.record').first().click()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.rowtools')).toContainText('#6')
  await input.press('ArrowUp')
  await expect(page.locator('.rowtools')).toContainText('#6')
  const jump = page.getByLabel('Go to line')
  await jump.fill('4')
  await jump.press('Enter')
  await expect(page.getByRole('alert')).toContainText('hidden')
  await page.getByText('Continuous').click()
  await page.getByText('Split').click()
  await page.getByTitle('Clear search').click()
  await expect(page.locator('.rowtools')).toContainText('#6')
  await page.getByTitle('Copy line').click()
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(raw)
  await page.getByTitle('Regular expression').click()
  await input.fill('[')
  await expect(
    page.getByText(/Invalid regular expression/).first(),
  ).toBeVisible()
  await open(page, '{"second":true}')
  await expect(page.locator('.tree')).toContainText('second')
  expect(traffic).toEqual([])
  expect(
    await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage, location.href]),
    ),
  ).not.toMatch(/private/i)
})
test('paste, markdown and literal escapes', async ({ page }) => {
  await page.getByText('Paste text').click()
  await page.getByLabel('JSONL', { exact: true }).fill(
    JSON.stringify({
      text: '# Title\n\n**bold** \\n\n\n![image](https://example.invalid/no) [link](javascript:alert(1)) <script>throw 1</script>\n\n```json\n{"ok":true}\n```',
    }),
  )
  await page.getByText('Open text').click()
  await page.getByText('Readable').click()
  await expect(page.locator('.rich h1')).toHaveText('Title')
  await expect(page.locator('.rich')).toContainText('\\n')
  await expect(page.locator('.rich strong')).toHaveText('bold')
  await expect(page.locator('.rich')).toContainText('<script>throw 1</script>')
  await expect(page.locator('.rich .hljs-attr')).toBeVisible()
  await expect(page.locator('.rich img,.rich script,.rich a')).toHaveCount(0)
})
test('Readable preserves literal HTML in diff results and feedback', async ({
  page,
}, info) => {
  const result = `Diff: index.html

diff --git a/index.html b/index.html
index 97c089b..6561a78 100644
--- a/index.html
+++ b/index.html
@@ -4,10 +4,10 @@
     <meta charset="UTF-8" />
     <link rel="icon" type="image/svg+xml" href="/src/assets/react.svg" />
     <meta name="viewport" content="width=device-width, initial-scale=1.0" />
-    <title>React Demo · 计数器</title>
+    <title>React Demo · 计数器1111111</title>
   </head>
   <body>
     <div id="root"></div>
     <script type="module" src="/src/main.tsx"></script>
   </body>
-</html>
+</html1>
`
  const feedback = 'read_diff_file result:\n' + result
  const html =
    '<div>Hello</div>\n<img src="/never-request" />\n<script>throw 1</script>'
  const requests: string[] = []
  page.on('request', (request) => {
    if (!request.url().startsWith('blob:')) requests.push(request.url())
  })
  await open(page, JSON.stringify({ result, feedback, html }))
  await page.getByText('Readable').click()
  const fields = page.locator('.rich')
  await expect(fields).toHaveCount(3)
  expect(await fields.allTextContents()).toEqual([result, feedback, html])
  await expect(fields.first().locator('.removed').first()).toHaveText(
    '-    <title>React Demo · 计数器</title>',
  )
  await expect(fields.first().locator('.added').first()).toHaveText(
    '+    <title>React Demo · 计数器1111111</title>',
  )
  await fields.first().screenshot({ path: info.outputPath('diff.png') })
  await page.getByText('Continuous').click()
  await expect(fields).toHaveCount(3)
  expect(await fields.allTextContents()).toEqual([result, feedback, html])
  await expect(
    page.locator('.rich :is(ul,li,meta,title,link,script,img,#root)'),
  ).toHaveCount(0)
  await expect(page).toHaveTitle('JSONL Reviewer')
  expect(requests).toEqual([])
})
test('mobile, Chinese, dark mode, drag file and long line', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.keyboard.press('Tab')
  await expect(page.locator('.brand')).toBeFocused()
  await page.getByTitle('中文').click()
  await page.getByLabel('主题').click()
  await page.getByText('深色').click()
  await expect(page.getByText('打开文件', { exact: true })).toBeInViewport()
  await page.screenshot({ path: info.outputPath('mobile.png') })
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer()
    d.items.add(
      new File([JSON.stringify({ name: '中'.repeat(3000) })], 'long.jsonl'),
    )
    return d
  })
  await page.dispatchEvent('.hero', 'drop', { dataTransfer: dt })
  await page.locator('.record').first().click()
  await page.getByText('Readable').click()
  await expect(page.locator('.rich')).toBeVisible()
  await page.getByText('全部折叠').click()
  await expect(page.locator('.rich')).toHaveCount(0)
  await page.getByText('全部展开').click()
  await expect(page.locator('.rich')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  )
  await page.getByTitle('记录').click()
  await expect(page.locator('.record')).toBeVisible()
})
test('empty data, bad lines, no matches and line bounds', async ({ page }) => {
  await open(page, '')
  await expect(page.getByRole('alert')).toContainText('Empty file')
  await open(page, '{}\n\nwrong\n[42]\n')
  await expect(page.getByTestId('stats')).toContainText('4 lines')
  await expect(page.getByText('2 invalid')).toBeVisible()
  await page.locator('.record').nth(2).click()
  await expect(page.locator('.raw')).toHaveText('wrong')
  const jump = page.getByLabel('Go to line')
  await jump.fill('5')
  await jump.press('Enter')
  await expect(page.getByRole('alert')).toContainText('out of range')
  const input = page.getByPlaceholder('Search records…')
  await input.fill('not-found')
  await expect(page.locator('.feedback')).toContainText('No matches')
  await input.press('Escape')
  await expect(page.locator('.raw')).toHaveText('wrong')
  await jump.fill('4')
  await jump.press('Enter')
  await expect(page.locator('.tree')).toContainText('42')
})
test('layout switch, scroll position, and navigation across virtual windows', async ({
  page,
}) => {
  await open(
    page,
    Array.from({ length: 4700 }, (_, i) =>
      JSON.stringify({ id: i + 1, note: 'item-' + (i + 1) }),
    ).join('\n'),
  )
  const jump = page.getByLabel('Go to line')
  const selected = page.locator('.record[aria-current=true] > b')
  await expect(page.getByTestId('stats')).toContainText('4,700 lines')
  for (const line of [4700, 1, 1200, 2700]) {
    await jump.fill(String(line))
    await jump.press('Enter')
    await expect(selected).toHaveText('#' + line)
    await expect(selected).toBeInViewport()
  }
  await page.getByText('Continuous').click()
  const head = page.locator('.entry-head').getByText('#2700', { exact: true })
  await expect(head).toBeInViewport()
  await page.locator('.scroll-list').hover()
  await page.mouse.wheel(0, 800)
  await expect(head).not.toBeInViewport()
  const top = await page.locator('.scroll-list').evaluate((el) => {
    const y = el.getBoundingClientRect().top
    return Array.from(el.querySelectorAll('.entry'))
      .find((row) => row.getBoundingClientRect().bottom > y)
      ?.querySelector('b')?.textContent
  })
  expect(top).toBeTruthy()
  await page.getByText('Split').click()
  await expect(selected).toHaveText(top!)
  await expect(selected).toBeInViewport()
})
