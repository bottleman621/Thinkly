import { test, expect, type Page } from '@playwright/test'

test.use({ launchOptions: { args: ['--screen-info={1440x900}'] } })

const answer = (page: Page) => page.getByRole('region', { name: 'AI Response' })
const insights = (page: Page) => page.getByRole('region', { name: 'Live Insights' })
const toolbar = (page: Page) => page.getByRole('region', { name: 'Thinkly toolbar' })
const composer = (page: Page) => page.getByLabel('Ask Thinkly', { exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test.beforeEach(async ({ page }) => {
  await page.route('**/api/status', (r) =>
    r.fulfill({
      json: {
        version: 2,
        providers: [{ id: 'codex', name: 'ChatGPT', available: true, detail: 'Mock' }],
        native: false,
      },
    }),
  )
  await page.route('**/api/answer', (r) =>
    r.fulfill({ contentType: 'application/x-ndjson', body: '{"delta":"Sample answer"}\n{"done":true}\n' }),
  )
  const connected = page.waitForResponse('**/api/status')
  await page.goto('/')
  await connected
  await expect(answer(page).locator('.prose')).toContainText('40%')
})

test('the toolbar, insights and response drag independently and reset', async ({ page }) => {
  await page.evaluate(() => document.fonts.ready)
  const panels = [toolbar(page), insights(page), answer(page)]
  const handles = [
    toolbar(page).locator('[data-drag] .wordmark'),
    insights(page).locator('[data-drag] > b'),
    answer(page).locator('[data-drag] > b'),
  ]
  const original = await Promise.all(panels.map(async (panel) => (await panel.boundingBox())!))
  async function drag(index: number) {
    const grip = (await handles[index].boundingBox())!
    const x = grip.x + grip.width / 2
    const y = grip.y + grip.height / 2
    const dx = original[index].x > 100 ? -60 : 60
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y, { steps: 8 })
    await page.mouse.up()
    await expect
      .poll(async () => Math.abs((await panels[index].boundingBox())!.x - original[index].x))
      .toBeGreaterThan(50)
  }
  async function expectHome(index: number) {
    await expect
      .poll(async () => {
        const box = (await panels[index].boundingBox())!
        return Math.hypot(box.x - original[index].x, box.y - original[index].y)
      })
      .toBeLessThan(1)
  }
  for (const i of panels.keys()) {
    await drag(i)
    for (const other of panels.keys()) if (other !== i) await expectHome(other)
    await handles[i].dblclick()
    await expectHome(i)
  }
  await drag(0)
  await drag(2)
  await button(page, 'More options').click()
  await button(page, 'Reset layout').click()
  for (const i of panels.keys()) await expectHome(i)
})

test('hiding the panels and closing an answer both preserve the current reply', async ({ page }) => {
  const current = answer(page).locator('h3')
  const question = await current.innerText()
  await button(page, 'Hide panels').click()
  await expect(answer(page)).toBeHidden()
  await expect(insights(page)).toBeHidden()
  await expect(toolbar(page)).toBeVisible()
  await button(page, 'Show panels').click()
  await expect(insights(page)).toBeVisible()
  await expect(current).toHaveText(question)
  await answer(page).getByTitle('Close answer').click()
  await expect(answer(page)).toBeHidden()
  await expect(insights(page)).toBeVisible()
  await button(page, 'Ask AI').click()
  await expect(current).toHaveText(question)
  await expect(answer(page).locator('.prose')).toContainText('40%')
  await expect(composer(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(composer(page)).toBeHidden()
  await expect(current).toHaveText(question)
})

test('Live Insights can summarize, show the transcript, and send a line to the assistant', async ({
  page,
}) => {
  const panel = insights(page)
  const summary = panel.getByTitle('Toggle summary')
  await summary.click()
  await expect(summary).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.locator('.recap')).toContainText('data')
  await summary.click()
  await expect(panel.locator('.recap')).toBeHidden()
  await button(page, 'Show transcript').click()
  const lines = panel.getByTitle('Ask about this line')
  await expect(lines).toHaveCount(3)
  const question = 'Can you walk me through a time you used data to make a design decision?'
  const request = page.waitForRequest('**/api/answer')
  await lines.filter({ hasText: question }).click()
  expect((await request).postDataJSON().question).toBe(question)
  await expect(answer(page).locator('h3')).toHaveText(question)
  await expect(answer(page).locator('.prose')).toHaveText('Sample answer')
  await button(page, 'Show actions').click()
  await expect(lines).toHaveCount(0)
  await expect(button(page, 'Suggest follow-up questions')).toBeVisible()
})

test('a new chat clears prior answer context and keeps earlier replies accessible', async ({ page }) => {
  const panel = answer(page)
  await panel.getByTitle('Answer options').click()
  await button(page, 'New chat').click()
  await expect(panel.locator('.prose')).toHaveCount(0)
  await expect(composer(page)).toBeFocused()
  const question = 'Here is another question'
  await composer(page).fill(question)
  const post = page.waitForRequest('**/api/answer')
  await composer(page).press('Enter')
  expect((await post).postDataJSON()).toMatchObject({ question, history: '' })
  await expect(composer(page)).toBeHidden()
  await expect(panel.locator('.prose')).toHaveText('Sample answer')
  await panel.getByTitle('Answer options').click()
  await button(page, 'Previous answer').click()
  await expect(panel.locator('.prose')).toContainText('40%')
})

test('the right-edge popup returns the conversation and draft to Thinkly', async ({ page, context }) => {
  await button(page, 'More options').click()
  await expect(button(page, 'Choose assistant')).toContainText('ChatGPT')
  const opened = context.waitForEvent('page')
  await button(page, 'Open on right edge').click()
  const popup = await opened
  await expect(answer(popup)).toBeVisible()
  await expect(answer(page)).toBeHidden()
  await expect(insights(page)).toBeVisible()
  expect(await popup.evaluate(() => matchMedia('(display-mode: picture-in-picture)').matches)).toBe(false)

  const question = 'How should I explain my design choices?'
  await button(popup, 'Ask AI').click()
  await composer(popup).fill(question)
  const request = page.waitForRequest('**/api/answer')
  await composer(popup).press('Enter')
  expect((await request).postDataJSON()).toMatchObject({ provider: 'codex', question })
  await expect(answer(popup).locator('h3')).toHaveText(question)
  await expect(answer(popup).locator('.prose')).toHaveText('Sample answer')
  await button(popup, 'Ask AI').click()
  await composer(popup).fill('What changed after testing?')
  const closed = popup.waitForEvent('close')
  await popup.getByTitle('Return to Thinkly').click()
  await closed
  await expect(answer(page).locator('h3')).toHaveText(question)
  await expect(answer(page).locator('.prose')).toHaveText('Sample answer')
  await expect(composer(page)).toHaveValue('What changed after testing?')
  expect(context.pages()).toEqual([page])
})

test('cancelling the tab picker closes the floating assistant and preserves the demo', async ({ page }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      await new Promise((r) => setTimeout(r, 220))
      throw new DOMException('No', 'NotAllowedError')
    }
  })
  await button(page, 'Start live session').click()
  await button(page, 'Choose screen').click()
  await expect(page.getByRole('alert')).toContainText('cancelled')
  await button(page, 'Cancel').click()
  await expect(answer(page).locator('.prose')).toContainText('40%')
  await expect(toolbar(page).getByTitle('Play demo')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => !(window as any).documentPictureInPicture.window))
    .toBeTruthy()
})

test.describe('native window size', () => {
  test.use({ viewport: null })

  test('floating window shows the picker, missing tab audio and paused states', async ({ page }) => {
    await page.evaluate(() => {
      navigator.mediaDevices.getDisplayMedia = () =>
        new Promise<MediaStream>((resolve) => {
          const canvas = document.createElement('canvas')
          canvas.getContext('2d')!.fillRect(0, 0, 80, 80)
          Object.assign(window, { shareTestTab: () => resolve(canvas.captureStream(1)) })
        })
    })
    const child = () =>
      page.evaluate(() => {
        const win = (window as any).documentPictureInPicture.window as Window | null
        return { text: win?.document.body.innerText, width: win?.innerWidth }
      })
    await button(page, 'Start live session').click()
    await button(page, 'Choose screen').click()
    await expect
      .poll(child)
      .toMatchObject({ text: expect.stringContaining('Choose your meeting tab'), width: 406 })
    expect((await child()).text).not.toContain('40%')
    await page.evaluate(() => (window as any).shareTestTab())
    await expect.poll(child).toMatchObject({ text: expect.stringContaining('No audio.') })
    await expect(insights(page)).toContainText('No audio.')
    await button(page, 'Pause').click()
    await expect.poll(child).toMatchObject({ text: expect.stringContaining('Capture paused') })
    await button(page, 'Resume').click()
    await expect.poll(child).toMatchObject({ text: expect.stringContaining('No audio.') })
    await button(page, 'End session').click()
    await expect.poll(child).toMatchObject({ text: undefined })
  })
})

test('compact view keeps a single clear panel and replaces insights with a response', async ({ page }) => {
  await button(page, 'More options').click()
  await page.getByRole('switch', { name: 'Compact view' }).click()
  await expect(insights(page).locator('.recap')).toBeVisible()
  await expect(answer(page)).toBeHidden()
  const dock = await toolbar(page).boundingBox()
  const card = await insights(page).boundingBox()
  expect(dock!.x).toBeCloseTo(card!.x, 0)
  expect(dock!.width).toBeCloseTo(card!.width, 0)
  await button(page, 'Suggest follow-up questions').click()
  await expect(answer(page).locator('.prose')).toContainText('Sample answer')
  await expect(insights(page)).toBeHidden()
  await button(page, 'Close answer').click()
  await expect(insights(page)).toBeVisible()
  await button(page, 'More options').click()
  await button(page, 'Reset layout').click()
  await expect(answer(page)).toBeVisible()
  await expect(insights(page)).toBeVisible()
})

test('glass opacity persists and menu remains accessible after moving the toolbar near the bottom', async ({
  page,
}) => {
  await button(page, 'More options').click()
  const opacity = page.getByRole('slider', { name: 'Glass opacity' })
  await opacity.fill('37')
  await button(page, 'More options').click()
  await page.reload()
  await expect(page.locator('.desktop')).toHaveCSS('--tint-level', '0.37')
  const box = await toolbar(page).locator('.wordmark').boundingBox()
  await page.mouse.move(box!.x + 14, box!.y + 8)
  await page.mouse.down()
  await page.mouse.move(200, 660, { steps: 6 })
  await page.mouse.up()
  await button(page, 'More options').click()
  await expect(button(page, 'Settings')).toBeInViewport()
  await button(page, 'Settings').click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
})
