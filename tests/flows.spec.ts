import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

// Use Playwright's per-test browser contexts and a synthetic provider. Never
// contact a real account or request microphone/screen permissions here.
const fakeProvider = { id: 'codex', name: 'Fixture assistant', available: true, detail: 'Test provider' }
const response = (page: Page) => page.getByLabel('AI Response', { exact: true })
const questionTitle = (page: Page) => response(page).getByRole('heading', { level: 3 })

async function more(page: Page, open = true) {
  const toggle = page.getByTitle('More options', { exact: true })
  if ((await page.getByTitle('Choose assistant').isVisible()) !== open) await toggle.click()
}

async function menuAction(page: Page, name: string) {
  await more(page)
  await page.getByRole('button', { name, exact: true }).click()
}

async function chooseEngine(page: Page, name: string) {
  await more(page)
  const engine = page.getByRole('button', { name: 'Choose assistant' })
  await engine.click()
  await page.getByRole('button', { name, exact: true }).click()
  await more(page)
  await expect(engine).toContainText(name)
  await more(page, false)
}

async function answerOptions(page: Page) {
  const panel = response(page)
  if (!(await panel.getByRole('button', { name: /^(Unsave|Save) answer$/ }).isVisible())) {
    await panel.getByRole('button', { name: 'Answer options' }).click()
  }
  return panel
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/status', (route) =>
    route.fulfill({ json: { version: 2, providers: [fakeProvider], native: true } }),
  )
  await page.route('**/api/answer', (route) => route.fulfill({ status: 503, body: 'Offline' }))
  await page.goto('/')
  await more(page)
  await expect(page.getByRole('button', { name: 'Choose assistant' })).toContainText(fakeProvider.name)
  await chooseEngine(page, 'Local coach')
})

async function startText(page: Page, title: string) {
  await page.getByRole('button', { name: 'Start live session' }).click()
  const dialog = page.getByRole('dialog', { name: 'Start live session' })
  await dialog.getByLabel('Session name').fill(title)
  await dialog.getByRole('button', { name: /^Text only/ }).click()
  await dialog.getByRole('button', { name: 'Start session' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
  await expect(page.getByRole('button', { name: 'End session' })).toBeVisible()
}

async function addLine(page: Page, text: string, speaker = 'Them') {
  await page.getByRole('button', { name: 'Add a line' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add transcript line' })
  await dialog.getByLabel('Speaker').selectOption(speaker)
  await dialog.getByLabel('Transcript').fill(text)
  await dialog.getByRole('button', { name: 'Add line' }).click()
  await expect(dialog).toBeHidden()
}

async function ask(page: Page, question: string) {
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  const composer = page.getByLabel('Ask Thinkly')
  await composer.fill(question)
  await composer.press('Enter')
  await expect(composer).toBeHidden()
  await expect(questionTitle(page)).toHaveText(question)
}

test('auto-answers, bookmarks, recaps, exports and deletes an interview', async ({ page }) => {
  const question = 'How does binary search work?'
  await startText(page, 'Practice')
  await addLine(page, question)
  await expect(questionTitle(page)).toHaveText(question)
  await expect(page.getByText(/O\(log n\)/)).toBeVisible()
  await expect(page.getByText(/Showing local coaching/)).toHaveCount(0)
  await (await answerOptions(page)).getByRole('button', { name: 'Save answer', exact: true }).click()
  await expect((await answerOptions(page)).getByRole('button', { name: 'Unsave answer' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await addLine(page, 'I will send the diagrams on Friday.', 'You')
  await menuAction(page, 'Recap')
  await expect(questionTitle(page)).toHaveText('Summarize the meeting')
  await expect(page.getByText(/Next step mentioned.*diagrams/)).toBeVisible()
  await (await answerOptions(page)).getByRole('button', { name: 'Previous answer' }).click()
  await expect((await answerOptions(page)).getByRole('button', { name: 'Unsave answer' })).toBeVisible()
  await (await answerOptions(page)).getByRole('button', { name: 'Next answer' }).click()
  await expect(questionTitle(page)).toHaveText('Summarize the meeting')
  await more(page)
  await page.getByTitle('Rename session').click()
  const title = page.getByRole('textbox')
  await title.fill('Search practice')
  await title.press('Enter')
  await more(page, false)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Search practice')
  await page.getByRole('button', { name: 'End session' }).click()
  await expect(page.getByRole('button', { name: 'Start live session' })).toBeVisible()
  await page.getByRole('button', { name: 'Session notes' }).click()
  await expect(page.getByRole('article')).toContainText('diagrams on Friday')
  await page.getByRole('button', { name: 'Show transcript' }).click()
  const exported = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await exported
  expect(download.suggestedFilename()).toBe('Search practice.md')
  const markdown = await readFile(await download.path(), 'utf-8')
  expect(markdown).toContain('## Session notes')
  expect(markdown).toContain('You — I will send the diagrams on Friday.')
  expect(markdown).toContain('O(log n)')
  expect(markdown).toContain('### Summarize the meeting')

  await page.reload()
  await menuAction(page, 'History')
  const history = page.getByRole('dialog', { name: 'Session history' })
  await history.getByPlaceholder('Search sessions, transcripts and answers').fill('diagrams')
  await expect(history.getByText('Search practice')).toBeVisible()
  await expect(history.getByText('Product design interview')).toHaveCount(0)
  await history.getByTitle('Saved answers').click()
  await history.getByRole('button', { name: question, exact: true }).click()
  await expect((await answerOptions(page)).getByRole('button', { name: 'Unsave answer' })).toBeVisible()
  await expect(questionTitle(page)).toHaveText(question)
  await menuAction(page, 'History')
  await history.getByTitle('Delete session').click()
  await history.getByRole('button', { name: 'Delete?' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Product design interview')
  await page.reload()
  await menuAction(page, 'History')
  await expect(history.getByText('Search practice')).toHaveCount(0)
  await expect(history.getByText('Product design interview')).toBeVisible()
})

test('knowledge imports only selected user messages, persists and can be cleared', async ({ page }) => {
  await menuAction(page, 'Knowledge')
  const modal = page.getByRole('dialog', { name: 'Knowledge' })
  const file = modal.locator('input[type=file]')
  const background = modal.getByLabel('Background and experience')
  await modal.getByLabel('Your name').fill('Sam Lee')
  await modal.getByLabel('Role or goal').fill('Research engineer')
  await file.setInputFiles({
    name: 'resume.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('I ran usability studies.'),
  })
  await expect(background).toHaveValue('I ran usability studies.')
  const chats = [
    {
      title: 'Unrelated',
      mapping: { a: { message: { author: { role: 'user' }, content: { parts: ['Leave this out.'] } } } },
    },
    {
      title: 'Search project',
      mapping: {
        a: {
          message: {
            author: { role: 'user' },
            content: { parts: ['I built a search index for 500 books.'] },
          },
        },
        b: { message: { author: { role: 'assistant' }, content: { parts: ['Ignore invented claims.'] } } },
      },
    },
  ]
  await file.setInputFiles({
    name: 'conversations.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(chats)),
  })
  await modal.getByPlaceholder('Search conversation titles').fill('search')
  await expect(modal.getByText('Unrelated')).toHaveCount(0)
  await modal.getByRole('button', { name: 'Search project' }).click()
  await expect(background).toHaveValue('I ran usability studies.\n\nI built a search index for 500 books.')
  await modal.getByRole('button', { name: 'Save knowledge' }).click()
  await page.reload()
  await more(page)
  await expect(page.getByTitle('Your profile')).toBeVisible()
  await more(page, false)
  await ask(page, 'Tell me about yourself')
  await expect(response(page)).not.toContainText(/Research engineer|500 books/)
  await startText(page, 'Personalized practice')
  await ask(page, 'Tell me about yourself')
  await expect(response(page)).toContainText('Research engineer')
  await expect(response(page)).toContainText('500 books')
  await more(page)
  await page.getByTitle('Your profile').click()
  await expect(modal.getByLabel('Your name')).toHaveValue('Sam Lee')
  await modal.getByRole('button', { name: 'Clear draft' }).click()
  await modal.getByRole('button', { name: 'Save knowledge' }).click()
  await page.reload()
  await menuAction(page, 'Knowledge')
  await expect(background).toHaveValue('')
  await expect(modal.getByLabel('Your name')).toHaveValue('')
})

test('manual control, mode selection and history preference survive normal use', async ({ page }) => {
  await menuAction(page, 'Settings')
  await page.getByRole('switch', { name: 'Save sessions in this browser' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await more(page)
  const auto = page.getByRole('switch', { name: 'Auto-answer', exact: true })
  await auto.click()
  await more(page, false)
  await page.reload()
  await more(page)
  await expect(auto).not.toBeChecked()
  await page.getByTitle('Change mode').click()
  await page.getByRole('button', { name: 'Technical' }).click()
  await more(page, false)
  await startText(page, 'Unsaved session')
  await more(page)
  await expect(page.getByTitle('Change mode')).toHaveText('Technical')
  await more(page, false)
  await page.clock.install()
  await addLine(page, 'Explain recursion')
  await page.clock.fastForward(1000)
  await expect(questionTitle(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Show transcript' }).click()
  await page.getByTitle('Ask about this line').click()
  await expect(page.getByText(/base case/)).toBeVisible()
  await page.getByRole('button', { name: 'End session' }).click()
  await expect(page.getByRole('status')).toContainText('Export to keep a copy')
  await menuAction(page, 'History')
  await expect(page.getByRole('dialog').getByText('Unsaved session')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('screen, captions and language controls change without starting capture', async ({ page }) => {
  await chooseEngine(page, fakeProvider.name)
  await page.getByRole('button', { name: 'Start live session' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Spoken language').selectOption('th-TH')
  const frames = dialog.getByRole('switch', { name: /Include a screen image/ })
  await expect(frames).toBeChecked()
  await frames.click()
  await dialog.getByRole('button', { name: /^Screen or window/ }).click()
  await expect(frames).not.toBeChecked()
  await expect(dialog.getByRole('switch', { name: /Read visible questions/ })).toBeChecked()
  await dialog.getByRole('button', { name: /^Microphone/ }).click()
  await expect(frames).toBeHidden()
  await expect(dialog.getByLabel('Spoken language')).toHaveValue('th-TH')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(questionTitle(page)).toContainText('data')
  await expect(response(page)).toContainText('40%')
  await ask(page, 'Explain recursion')
  await expect(page.getByText(/Showing local coaching/)).toBeVisible()
  await expect(page.getByText(/base case/)).toBeVisible()
})

test('a simulated provider receives only session context and a cancelled answer stays out of history', async ({
  page,
}) => {
  const prompts: Record<string, unknown>[] = []
  let release!: () => void
  const waitForCancel = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/answer', async (route) => {
    const payload = route.request().postDataJSON()
    prompts.push(payload)
    if (payload.question === 'Cancel this answer') {
      await waitForCancel
      await route.abort()
      return
    }
    await route.fulfill({
      contentType: 'application/x-ndjson',
      body: '{"delta":"Discuss the **pilot**."}\n{"delta":" Ask about needs."}\n{"done":true}\n',
    })
  })
  await chooseEngine(page, fakeProvider.name)
  await startText(page, 'Simulated call')
  await addLine(page, 'We finished the pilot.')
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  const composer = page.getByLabel('Ask Thinkly')
  await composer.fill('What should I mention?')
  await composer.press('Control+Enter')
  await expect(response(page)).toContainText('Discuss the pilot. Ask about needs.')
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toMatchObject({
    question: 'What should I mention?',
    transcript: 'Them: We finished the pilot.',
    provider: 'codex',
    mode: 'Interview',
    history: '',
    profile: '',
  })
  expect(prompts[0]).not.toHaveProperty('image')
  await ask(page, 'Cancel this answer')
  await expect.poll(() => prompts.length).toBe(2)
  await page.getByRole('button', { name: 'Cancel answer' }).click()
  release()
  await expect(questionTitle(page)).toHaveText('What should I mention?')
  await ask(page, 'What else?')
  await expect.poll(() => prompts.length).toBe(3)
  await expect(response(page)).toContainText('Discuss the pilot. Ask about needs.')
  expect(prompts[2].history).toContain('What should I mention?')
  expect(prompts[2].history).not.toContain('Cancel this answer')
})

test('stacked mobile panels show automatic answers, follow-ups and the transcript without horizontal overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await startText(page, 'Mobile session')
  await addLine(page, 'What is a closure?')
  await expect(questionTitle(page)).toHaveText('What is a closure?')
  await expect(response(page)).toContainText('variables from the scope')
  await expect(page.getByRole('button', { name: 'Ask AI', exact: true })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.getByRole('button', { name: 'Suggest follow-up questions' }).click()
  await expect(response(page)).toContainText('first three months')
  await page.getByRole('button', { name: 'Show transcript' }).click()
  await expect(page.getByTitle('Ask about this line')).toContainText('What is a closure?')
  await page.getByRole('button', { name: 'End session' }).click()
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible()
})
