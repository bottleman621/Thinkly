import { test, expect, type Page } from '@playwright/test'

type Command = { op: string; source?: string; language?: string }
type MockWindow = Window & typeof globalThis & { captureCommands: Command[] }

async function startMacMeeting(page: Page, signedIn: Promise<void> = Promise.resolve()) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    const commands: Command[] = []
    const thinkly = {
      postMessage(command: Command) {
        if (['start', 'pause', 'resume', 'stop'].includes(command.op)) commands.push(command)
      },
    }
    Object.defineProperty(window, 'captureCommands', { value: commands })
    Object.defineProperty(window, 'webkit', { value: { messageHandlers: { thinkly } } })
  })
  const commands = () => page.evaluate(() => (window as MockWindow).captureCommands)
  const capture = (detail: Record<string, unknown>) =>
    page.evaluate((detail) => {
      window.dispatchEvent(new CustomEvent('thinkly-capture', { detail }))
    }, detail)
  const togglePanels = () =>
    page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('thinkly-key', { detail: 'toggle' }))
    })
  const requests: Record<string, unknown>[] = []
  await page.route('**/api/status', async (route) => {
    await signedIn
    return route.fulfill({
      json: {
        version: 2,
        providers: [{ id: 'codex', name: 'ChatGPT', available: true, detail: 'Mock' }],
        native: true,
      },
    })
  })
  await page.route('**/api/answer', (route) => {
    const request = route.request().postDataJSON()
    requests.push(request)
    const delta = request.image ? 'Search by halving the range.' : 'Use keys to look up values.'
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: JSON.stringify({ delta }) + '\n{"done":true}\n',
    })
  })

  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: 'Start live session' })
  const insights = page.getByRole('region', { name: 'Live Insights' })
  const answer = page.getByRole('region', { name: 'AI Response' })
  await button('Start live session').click()
  await expect(dialog.getByRole('button', { name: /Meeting window with audio/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(dialog.getByRole('switch', { name: /Include a screen image/ })).toBeChecked()
  await expect(dialog.getByRole('switch', { name: 'Auto-answer questions' })).toBeChecked()
  await expect(dialog.getByRole('switch', { name: 'Float answers over the call' })).toHaveCount(0)
  await dialog.getByLabel('Spoken language').selectOption('en-GB')
  await button('Choose screen').click()
  await expect.poll(commands).toEqual([{ op: 'start', source: 'tab', language: 'en-GB' }])
  await expect(dialog).toBeVisible()
  await capture({ type: 'ready', audio: true, screen: true })
  await expect(dialog).toBeHidden()
  await expect(page.getByTitle('Listening', { exact: true })).toBeVisible()

  const frame = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.getContext('2d')!.fillText('Sorted list: 1, 2, 3, 4', 10, 20)
    return canvas.toDataURL('image/jpeg')
  })
  return { commands, capture, togglePanels, requests, button, insights, answer, frame }
}

test('Mac meeting capture answers from speech and drops screen and speech data on pause', async ({
  page,
}) => {
  const { commands, capture, togglePanels, requests, button, insights, answer, frame } =
    await startMacMeeting(page)
  await capture({ type: 'frame', url: frame })
  await capture({ type: 'interim', text: 'What is binary' })
  await expect(insights.locator('.heard')).toHaveText('What is binary')
  expect(requests).toHaveLength(0)
  const first = 'What is binary search?'
  await capture({ type: 'final', text: first })
  await expect(insights.locator('.heard')).toHaveText(first)
  await expect(answer.locator('h3')).toHaveText(first)
  await expect(answer.locator('.prose')).toHaveText('Search by halving the range.')
  await expect(answer.locator('.trace')).toContainText('ChatGPT')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({
    provider: 'codex',
    question: first,
    transcript: 'Them: ' + first,
    image: frame,
  })

  await togglePanels()
  await expect(answer).toBeHidden()
  await expect(insights).toBeHidden()
  await expect(button('Show panels')).toBeVisible()
  await togglePanels()
  await expect(answer.locator('h3')).toHaveText(first)

  await capture({ type: 'interim', text: 'Unfinished sentence' })
  await expect(insights.locator('.heard')).toHaveText('Unfinished sentence')
  await button('Pause').click()
  await expect(insights.getByText('Capture paused')).toBeVisible()
  await capture({ type: 'frame', url: frame })
  await capture({ type: 'final', text: 'What is a queue?' })
  await capture({ type: 'interim', text: 'Still paused' })
  await button('Resume').click()
  await expect(insights.locator('.heard')).toHaveText(first)
  const second = 'What is a hash map?'
  await capture({ type: 'final', text: second })
  await expect(answer.locator('h3')).toHaveText(second)
  await expect(answer.locator('.prose')).toHaveText('Use keys to look up values.')
  await expect(answer.locator('.trace')).toContainText('ChatGPT')
  expect(requests).toHaveLength(2)
  expect(requests[1]).toMatchObject({
    question: second,
    transcript: 'Them: ' + first + '\nThem: ' + second,
  })
  expect(requests[1]).not.toHaveProperty('image')

  await button('End session').click()
  await expect(button('Start live session')).toBeVisible()
  const saved = await page.evaluate(() => localStorage.getItem('thinkly.history'))
  expect(saved).toContain(first)
  expect(saved).not.toContain('base64')
  expect((await commands()).map(({ op }) => op)).toEqual(['start', 'pause', 'resume', 'stop'])
  await capture({ type: 'final', text: 'What is a stack?' })
  await button('Show transcript').click()
  await expect(insights.locator('.line.them')).toHaveCount(2)
})

test('Mac finals join within three seconds and a duplicate joined question is discarded', async ({
  page,
}) => {
  await page.clock.install()
  const { capture, requests, button, insights, answer, frame } = await startMacMeeting(page)
  await capture({ type: 'frame', url: frame })
  const first = 'Can you explain why'
  const second = 'you chose this particular approach to the project?'
  const joined = first + ' ' + second
  await capture({ type: 'final', text: first })
  await expect(insights.locator('.heard')).toHaveText(first)
  await page.clock.fastForward(1500)
  expect(requests).toHaveLength(0)
  await capture({ type: 'final', text: second })
  await expect(answer.locator('h3')).toHaveText(joined)
  await expect(answer.locator('.trace')).toContainText('ChatGPT')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ question: joined, transcript: 'Them: ' + joined })

  await capture({ type: 'final', text: first })
  await expect(insights.locator('.heard')).toHaveText(first)
  await capture({ type: 'final', text: second })
  await expect(insights.locator('.heard')).toHaveText(joined)
  await page.clock.fastForward(800)
  await button('Show transcript').click()
  const lines = insights.locator('.line.them')
  await expect(lines).toHaveCount(1)
  await expect(lines.first()).toContainText(joined)
  expect(requests).toHaveLength(1)

  // A much later statement cannot complete the old phrase.
  await capture({ type: 'final', text: 'Can you explain' })
  await page.clock.fastForward(3100)
  await capture({ type: 'final', text: 'the first step' })
  await page.clock.fastForward(800)
  await expect(lines).toHaveCount(3)
  await expect(lines.nth(1)).toContainText('Can you explain')
  await expect(lines.nth(2)).toContainText('the first step')
  expect(requests).toHaveLength(1)
  // Together they are still something the interviewer wants answered.
  await page.clock.fastForward(1000)
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[1]).toMatchObject({ automatic: 'check', question: 'Can you explain the first step' })
  await button('End session').click()
})

test('Mac pause clears pending fragments and lets a repeated question through after resume', async ({
  page,
}) => {
  await page.clock.install()
  const { capture, requests, button, insights, answer, frame } = await startMacMeeting(page)
  await capture({ type: 'frame', url: frame })
  const question = 'How do you decide what to prioritize?'
  await capture({ type: 'final', text: question })
  await expect(answer.locator('.trace')).toContainText('ChatGPT')
  expect(requests).toHaveLength(1)

  await capture({ type: 'final', text: 'What is your biggest' })
  await expect(insights.locator('.heard')).toHaveText('What is your biggest')
  await button('Pause').click()
  await expect(insights.getByText('Capture paused')).toBeVisible()
  await capture({ type: 'final', text: 'private comment while paused' })
  await button('Resume').click()
  await capture({ type: 'final', text: 'challenge today' })
  await expect(insights.locator('.heard')).toHaveText('challenge today')
  await page.clock.fastForward(800)
  expect(requests).toHaveLength(1)
  await capture({ type: 'final', text: question })
  await expect.poll(() => requests.length).toBe(2)
  await expect(answer.locator('.prose')).toHaveText('Use keys to look up values.')
  expect(requests[1]).toMatchObject({
    question,
    transcript: [question, 'What is your biggest', 'challenge today', question]
      .map((text) => 'Them: ' + text)
      .join('\n'),
  })
  expect(requests[1]).not.toHaveProperty('image')

  await button('End session').click()
  await expect(button('Start live session')).toBeVisible()
  await capture({ type: 'frame', url: frame })
  await capture({ type: 'interim', text: 'Late audio' })
  await capture({ type: 'final', text: 'What was the result?' })
  await page.clock.fastForward(1000)
  await button('Show transcript').click()
  await expect(insights.locator('.line.them')).toHaveCount(4)
  await expect(insights).not.toContainText(/Late audio|What was the result|private comment/)
  expect(requests).toHaveLength(2)
})

test('a blank or malformed Mac frame clears the previous image before answering', async ({ page }) => {
  const { capture, requests, button, answer, frame } = await startMacMeeting(page)
  for (const [url, question] of [
    ['', 'What is a hash map?'],
    ['data:image/jpeg;base64,invalid', 'What is a queue?'],
  ]) {
    await capture({ type: 'frame', url: frame })
    await capture({ type: 'frame', url })
    await capture({ type: 'final', text: question })
    await expect(answer.locator('h3')).toHaveText(question)
    await expect(answer.locator('.trace')).toContainText('ChatGPT')
    expect(requests.at(-1)?.question).toBe(question)
    expect(requests.at(-1)).not.toHaveProperty('image')
  }
  expect(requests).toHaveLength(2)
  await button('End session').click()
})

test('Mac speech permission guidance stays in Live Insights after the toast expires', async ({ page }) => {
  await page.clock.install()
  const { capture, requests, button, insights } = await startMacMeeting(page)
  const text = 'Allow Speech Recognition for Thinkly in System Settings → Privacy & Security.'
  await capture({ type: 'warning', audio: false, text })
  const toast = page.locator('.toast')
  await expect(toast).toContainText(text)
  await page.clock.fastForward(6000)
  await expect(toast).toBeHidden()
  await expect(insights.getByText(text)).toBeVisible()
  await expect(page.getByTitle('Listening', { exact: true })).toBeHidden()
  expect(requests).toHaveLength(0)
  await button('End session').click()
  await expect(insights).not.toContainText(text)
})

test('a silent meeting can switch to local Zoom captions without rereading the slide on resume', async ({
  page,
  request,
}) => {
  const status = await request.get('/api/status', { headers: { 'x-thinkly': '1' } })
  test.skip(!(await status.json()).native, 'Apple Vision reader unavailable')
  const { capture, requests, button, insights, answer } = await startMacMeeting(page)
  const frame = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1280
    canvas.height = 720
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#17171a'
    ctx.fillRect(0, 0, 1280, 720)
    ctx.font = '32px Arial'
    ctx.fillStyle = 'white'
    ctx.fillText('Alex: Can you explain binary search?', 80, 560)
    return canvas.toDataURL('image/jpeg')
  })
  let reads = 0
  page.on('response', (response) => {
    if (response.url().endsWith('/api/captions') && response.ok()) reads++
  })
  await capture({ type: 'frame', url: frame })
  await capture({ type: 'warning', text: 'No meeting sound yet.' })
  await expect(insights).toContainText('No meeting sound')
  expect(reads).toBe(0)
  await button('Read visible Zoom captions').click()
  await expect(answer.locator('h3')).toContainText('binary search', { timeout: 10000 })
  await expect(answer.locator('.trace')).toContainText('ChatGPT')
  expect(requests).toHaveLength(1)
  expect(requests[0].transcript).toContain('binary search')
  // Sound returns with the same question. The warning clears, but reading goes on.
  await capture({ type: 'final', text: 'can you explain binary search' })
  await expect(insights).not.toContainText('No meeting sound')
  await button('Pause').click()
  const paused = reads
  await button('Resume').click()
  await capture({ type: 'frame', url: frame })
  await expect.poll(() => reads, { timeout: 10000 }).toBeGreaterThanOrEqual(paused + 3)
  // The warning is gone, so the menu turns reading off.
  await button('More options').click()
  const reading = page.getByRole('switch', { name: 'Read visible questions' })
  await expect(reading).toBeChecked()
  await reading.click()
  await expect(reading).not.toBeChecked()
  await button('End session').click()
  expect(requests).toHaveLength(1)
})

for (const [name, line, automatic] of [
  ['a question', 'How do you decide what to prioritize?', true],
  ['an unusual prompt', 'Honestly, I doubt that would hold up with a million users.', 'check'],
])
  test(`Mac ${name} heard before the sign-in check finishes still reaches ChatGPT`, async ({ page }) => {
    let finish = () => {}
    const signedIn = new Promise<void>((resolve) => (finish = resolve))
    const { capture, requests, answer, frame } = await startMacMeeting(page, signedIn)
    await capture({ type: 'frame', url: frame })
    await capture({ type: 'final', text: line })
    await expect(answer.locator('.trace')).toContainText('ChatGPT')
    finish()
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ provider: 'codex', automatic, image: frame })
    expect(String(requests[0].question).toLowerCase()).toContain(line.toLowerCase().slice(0, -1))
  })
