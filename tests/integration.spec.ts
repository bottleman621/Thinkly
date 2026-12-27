import { expect, test, type Page } from '@playwright/test'

const response = (page: Page) => page.getByLabel('AI Response', { exact: true })

async function composer(page: Page) {
  const field = page.getByLabel('Ask Thinkly')
  if (!(await field.isVisible())) await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  return field
}

async function ask(page: Page, question: string) {
  const field = await composer(page)
  await field.fill(question)
  await field.press('Enter')
  await expect(field).toBeHidden()
  await expect(response(page).getByRole('heading', { level: 3 })).toHaveText(question)
}

// A shared screen that shows one caption.
async function shareQuestionSlide(page: Page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1280
      canvas.height = 720
      const ctx = canvas.getContext('2d')!
      function draw() {
        ctx.fillStyle = '#17171a'
        ctx.fillRect(0, 0, 1280, 720)
        ctx.font = '32px Arial'
        ctx.fillStyle = 'white'
        ctx.fillText('Alex: Can you explain binary search?', 80, 560)
      }
      draw()
      const stream = canvas.captureStream(4)
      const id = setInterval(() => {
        if (stream.active) {
          draw()
        } else clearInterval(id)
      }, 250)
      return stream
    }
  })
}

const sampleStatus = {
  version: 2,
  providers: [{ id: 'codex', name: 'ChatGPT', available: true, detail: 'Demo connection' }],
  native: true,
}

test('rejects untrusted calls to the answer service before using credentials', async ({
  request,
  baseURL,
}) => {
  const path = '/api/answer'
  const cross = await request.post(path, {
    headers: { 'x-thinkly': '1', origin: 'https://example.org' },
    data: {},
  })
  expect(cross.status()).toBe(403)
  const simple = await request.post(path, { headers: { origin: baseURL! }, data: {} })
  expect(simple.status()).toBe(403)
  const invalid = await request.post(path, {
    headers: { 'x-thinkly': '1', origin: baseURL! },
    data: { provider: 'invalid' },
  })
  expect(invalid.status()).toBe(400)
  const status = await request.get('/api/status', { headers: { 'x-thinkly': '1' } })
  expect(status.ok()).toBeTruthy()
  expect((await status.text()).includes('Bearer ')).toBeFalsy()
})
test('Mac imports selectable PDF content through the local PDFKit helper', async ({
  page,
  request,
  baseURL,
}) => {
  const status = await request.get('/api/status', { headers: { 'x-thinkly': '1' } })
  test.skip(!(await status.json()).native, 'Native reader not built')
  await page.setContent('<p>Fictional project. I built a neighborhood library.</p>')
  const pdf = await page.pdf()
  const result = await request.post('/api/pdf', {
    headers: { origin: baseURL!, 'x-thinkly': '1', 'Content-Type': 'application/pdf' },
    data: pdf,
  })
  expect((await result.json()).text).toContain('neighborhood library')
})

test('screen questions use the local reader, stop on pause and reach history as text', async ({
  page,
  request,
}) => {
  const status = await request.get('/api/status', { headers: { 'x-thinkly': '1' } })
  test.skip(!(await status.json()).native, 'Native reader not built')
  await page.route('**/api/answer', (route) => route.abort())
  await shareQuestionSlide(page)
  let reads = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/captions')) reads++
  })
  await page.goto('/')
  await page.getByTitle('More options').click()
  await page.getByTitle('Choose assistant').click()
  await page.getByRole('button', { name: 'Local coach' }).click()
  if (await page.getByTitle('Choose assistant').isVisible()) await page.getByTitle('More options').click()
  await page.getByRole('button', { name: 'Start live session' }).click()
  await page.getByText('Screen or window').click()
  await page.getByRole('button', { name: 'Choose screen' }).click()
  await expect(response(page)).toContainText('sorted', { timeout: 10000 })
  const pause = page.getByRole('button', { name: /^Pause( capture)?$/ })
  const resume = page.getByRole('button', { name: /^Resume( capture)?$/ })
  await pause.click()
  await expect(resume).toBeVisible()
  const beforePause = reads
  expect(beforePause).toBeGreaterThan(0)
  // Reading repeats about once a second, so a pause that leaks shows up here.
  await page.waitForTimeout(3000)
  expect(reads).toBe(beforePause)
  await resume.click()
  await expect(pause).toBeVisible()
  await expect.poll(() => reads).toBeGreaterThan(beforePause)
  await page.getByRole('button', { name: 'End session' }).click()
  await page.getByRole('button', { name: 'Session notes' }).click()
  await expect(page.getByRole('article').filter({ hasText: 'binary search' })).toBeVisible()
  await expect(page.locator('.toast')).toContainText('Session saved in History.')
  const saved = await page.evaluate(() => localStorage.getItem('thinkly.history'))
  expect(saved).toContain('binary search')
  expect(saved).not.toContain('base64')
})

test('a screen image goes out with a question but is never saved in the browser', async ({ page }) => {
  await shareQuestionSlide(page)
  await page.route('**/api/status', (r) => r.fulfill({ json: { ...sampleStatus, native: false } }))
  const images: (string | undefined)[] = []
  await page.route('**/api/answer', async (route) => {
    images.push(route.request().postDataJSON().image)
    await route.fulfill({
      contentType: 'application/x-ndjson',
      body: '{"delta":"Halve the range."}\n{"done":true}\n',
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start live session' }).click()
  await page.getByText('Screen or window').click()
  await page.getByRole('button', { name: 'Choose screen' }).click()
  // Wait until a frame can be read.
  await page.getByTitle('More options').click()
  await page.getByRole('button', { name: 'View shared screen' }).click()
  await expect(page.getByAltText('Current shared screen')).toBeVisible()
  await page.getByRole('dialog').getByTitle('Close').click()
  await ask(page, 'What is binary search?')
  await expect(response(page)).toContainText('Halve the range.')
  expect(images).toHaveLength(1)
  expect(images[0]).toMatch(/^data:image\/jpeg;base64,\/9j\//)
  const stored = () => page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))
  await expect.poll(stored).toContain('Halve the range.')
  expect(await stored()).not.toContain('base64')
  await page.getByRole('button', { name: 'End session' }).click()
  await expect(page.getByRole('button', { name: 'Start live session' })).toBeVisible()
  await expect(page.locator('.toast')).toContainText('Session saved in History.')
  const saved = await page.evaluate(() => localStorage.getItem('thinkly.history'))
  expect(saved).toContain('Halve the range.')
  expect(await stored()).not.toContain('base64')
})

test('answer uses personal context only in a new session, with a visible fallback if the model fails', async ({
  page,
}) => {
  await page.route('**/api/status', (r) => r.fulfill({ json: sampleStatus }))
  const inputs: Record<string, string>[] = []
  await page.route('**/api/answer', async (route) => {
    inputs.push(route.request().postDataJSON())
    await route.fulfill({
      contentType: 'application/x-ndjson',
      body: inputs.length === 1 ? '{"delta":"Hello"}\n{"done":true}\n' : '{"error":"Test timeout."}\n',
    })
  })
  await page.goto('/')
  await page.getByTitle('More options').click()
  await page.getByRole('button', { name: 'Knowledge', exact: true }).click()
  await page.getByPlaceholder('First name').fill('Sample User')
  const preference = 'Use plain language for a nontechnical teammate.'
  const style = page.getByLabel('Answer preferences')
  await expect(style).toHaveAccessibleDescription(/make a case with evidence/)
  await expect(style).toHaveValue('')
  await style.fill(preference)
  await page.getByText('Save knowledge').click()
  await page.reload()
  await ask(page, 'Who are you?')
  await expect(response(page)).toContainText('Hello')
  expect(inputs[0].profile).not.toContain('Sample User')
  expect(inputs[0].profile).not.toContain(preference)
  await page.getByRole('button', { name: 'Start live session' }).click()
  await page.getByText('Text only', { exact: true }).click()
  await page.getByRole('button', { name: 'Start session', exact: true }).click()
  await ask(page, 'Explain binary search')
  await expect(response(page)).toContainText('Test timeout')
  await expect(response(page)).toContainText('sorted')
  expect(inputs[1].profile).toContain('Sample User')
  expect(inputs[1].profile).toContain('Instructions: ' + preference)
  expect(inputs[1].transcript).toEqual('')
  expect(inputs[1].history).toEqual('')
})

test('floating window can return to the main app with an unsent draft', async ({ page }) => {
  await page.goto('/')
  await (await composer(page)).fill('Draft in progress')
  await page.getByTitle('More options').click()
  await page.getByTitle('Open floating window').click()
  await expect(page.getByText('Bring back')).toBeVisible()
  await page.getByText('Bring back').click()
  await expect(await composer(page)).toHaveValue('Draft in progress')
})

test('notes never carry over to a new session', async ({ page }) => {
  await page.route('**/api/answer', (route) => route.abort())
  await page.goto('/')
  for (const title of ['First', 'Second']) {
    await page.getByRole('button', { name: 'Start live session' }).click()
    await page.getByLabel('Session name').fill(title)
    await page.getByText('Text only', { exact: true }).click()
    await page.getByRole('button', { name: 'Start session', exact: true }).click()
    if (title === 'First') {
      await page.getByRole('button', { name: 'Add a line' }).click()
      await page.getByRole('dialog').getByLabel('Transcript').fill('We agreed to finish on Friday.')
      await page.getByRole('button', { name: 'Add line' }).click()
    }
    await page.getByRole('button', { name: 'End session' }).click()
    await expect(page.locator('.toast')).toContainText('Session saved in History.')
    if (title === 'First') await expect(page.getByRole('button', { name: 'Session notes' })).toBeVisible()
    else await expect(page.getByRole('button', { name: 'Session notes' })).toHaveCount(0)
  }
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('thinkly.history')!))
  expect(saved[0].title).toBe('Second')
  expect(JSON.stringify(saved[0])).not.toContain('Friday')
})

test('two browser sessions ending together retain both records', async ({ page, context }) => {
  const tabs = [page, await context.newPage()]
  await context.route('**/api/status', (r) => r.fulfill({ json: { ...sampleStatus, providers: [] } }))
  await context.route('**/api/answer', (r) => r.abort())
  await Promise.all(
    tabs.map(async (p, index) => {
      await p.goto('/')
      await p.getByRole('button', { name: 'Start live session' }).click()
      await p.getByLabel('Session name').fill('Parallel ' + index)
      await p.getByText('Text only', { exact: true }).click()
      await p.getByRole('button', { name: 'Start session', exact: true }).click()
      await p.getByRole('button', { name: 'Add a line' }).click()
      await p
        .getByRole('dialog')
        .getByLabel('Transcript')
        .fill('We discussed the release on day ' + index + '.')
      await p.getByRole('button', { name: 'Add line' }).click()
    }),
  )
  await Promise.all(tabs.map((p) => p.getByRole('button', { name: 'End session' }).click()))
  for (const p of tabs) {
    await expect(p.locator('.toast')).toContainText('Session saved in History.')
    await expect
      .poll(() =>
        p.evaluate(() =>
          JSON.parse(localStorage.getItem('thinkly.history') ?? '[]')
            .map((s: { title: string }) => s.title)
            .sort(),
        ),
      )
      .toEqual(['Parallel 0', 'Parallel 1'])
    expect(
      await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('thinkly.active.'))),
    ).toEqual([])
  }
})

test('an unavailable ChatGPT sign-in never redirects a question to a separate paid API', async ({
  page,
}) => {
  let requests = 0
  await page.route('**/api/status', (r) =>
    r.fulfill({
      json: {
        version: 2,
        native: false,
        providers: [
          { id: 'codex', name: 'ChatGPT', available: false, detail: 'Sign in' },
          { id: 'openai', name: 'OpenAI API', available: true, detail: 'Connected' },
        ],
      },
    }),
  )
  await page.route('**/api/answer', (r) => {
    requests++
    return r.abort()
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start live session' }).click()
  await page.getByText('Text only', { exact: true }).click()
  await page.getByRole('button', { name: 'Start session', exact: true }).click()
  await expect(page.getByText(/ChatGPT is not connected/).first()).toBeVisible()
  await ask(page, 'How does the system handle failures?')
  await expect(response(page).locator('.trace')).toContainText('Local coach')
  expect(requests).toBe(0)
})
