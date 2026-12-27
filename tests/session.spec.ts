import { test, expect, type Page } from '@playwright/test'

type Answer = { question: string; send: (event: object) => void }
type MockWindow = Window &
  typeof globalThis & { answers: Answer[]; posted: { op: string; history: string; name?: string }[] }

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const answer = (page: Page) => page.getByRole('region', { name: 'AI Response' })
const insights = (page: Page) => page.getByRole('region', { name: 'Live Insights' })
const history = (page: Page) => page.getByRole('dialog', { name: 'Session history' })
const toast = (page: Page) => page.locator('.toast')
const question = 'What is a hash map?'
const reply = 'A hash map stores values and finds each one quickly by its key.'

// Every page is the Mac overlay with a scripted assistant. Tests write each
// answer piece by piece, so they can act while it is still arriving.
test.beforeEach(async ({ context }) => {
  await context.route('**/api/status', (route) =>
    route.fulfill({
      json: {
        version: 2,
        providers: [{ id: 'codex', name: 'ChatGPT', available: true, detail: '' }],
        native: false,
      },
    }),
  )
  await context.route('**/api/answer', (route) => route.abort())
  await context.addInitScript(() => {
    const answers: Answer[] = []
    const posted: MockWindow['posted'] = []
    const thinkly = {
      postMessage: ({ op, name }: { op: string; name?: string }) =>
        posted.push({ op, name, history: localStorage.getItem('thinkly.history') ?? '' }),
    }
    const realFetch = window.fetch
    const fetch = async (url: string, init: RequestInit) => {
      if (url !== '/api/answer') return realFetch(url, init)
      const { readable, writable } = new TransformStream<string, string>()
      const writer = writable.getWriter()
      const sent: Answer = {
        question: JSON.parse(String(init.body)).question,
        send: (event) => void writer.write(JSON.stringify(event) + '\n').catch(() => {}),
      }
      const stop = () => void writer.abort(init.signal!.reason).catch(() => {})
      init.signal!.addEventListener('abort', stop)
      answers.push(sent)
      return new Response(readable.pipeThrough(new TextEncoderStream()))
    }
    Object.assign(window, { answers, posted, fetch, webkit: { messageHandlers: { thinkly } } })
  })
})

const capture = (page: Page, ...events: Record<string, unknown>[]) =>
  page.evaluate((events) => {
    for (const detail of events) window.dispatchEvent(new CustomEvent('thinkly-capture', { detail }))
  }, events)
const hear = (page: Page, ...lines: string[]) =>
  capture(page, ...lines.map((text) => ({ type: 'final', text })))
const posted = (page: Page) => page.evaluate(() => (window as MockWindow).posted)
const asked = (page: Page) =>
  page.evaluate(() => (window as MockWindow).answers.map(({ question }) => question))

/** Writes to the newest answer. */
const write = (page: Page, ...events: object[]) =>
  page.evaluate((events) => {
    for (const event of events) (window as MockWindow).answers.at(-1)!.send(event)
  }, events)

/** Writes the rest of the newest answer. */
async function finish(page: Page, rest = reply) {
  await write(page, { delta: rest }, { done: true })
  await expect(answer(page).locator('.prose')).toHaveText(reply)
  await expect(answer(page).locator('.trace')).toContainText('ChatGPT')
}

async function hearAndAnswer(page: Page) {
  await hear(page, question)
  await expect.poll(() => asked(page)).toEqual([question])
  await finish(page)
}

async function listen(page: Page, title: string) {
  if (page.url() === 'about:blank') await page.goto('/')
  await button(page, 'Start live session').click()
  await page.getByLabel('Session name').fill(title)
  await button(page, 'Choose screen').click()
  await expect.poll(async () => (await posted(page)).map(({ op }) => op)).toContain('start')
  await capture(page, { type: 'ready', audio: true, screen: false })
  await expect(page.getByTitle('Listening', { exact: true })).toBeVisible()
}

/** Restarts the page and opens a session the way a person would look for it. */
async function reopen(page: Page, title: string) {
  await page.reload()
  await button(page, 'More options').click()
  await button(page, 'History').click()
  await history(page).getByRole('button', { name: title }).click()
  await button(page, 'Show transcript').click()
  return insights(page).locator('.line')
}

for (const exit of ['End session', 'Quit Thinkly'])
  test(`${exit} saves the transcript and the answer`, async ({ page }) => {
    await listen(page, 'Final round')
    await hearAndAnswer(page)
    if (exit === 'Quit Thinkly') await button(page, 'More options').click()
    await button(page, exit).click()
    await expect(toast(page)).toContainText('Session saved in History.')
    if (exit === 'Quit Thinkly') {
      // The app closes on this message, so everything must be stored by then.
      const quit = async () => (await posted(page)).find(({ op }) => op === 'quit')?.history
      await expect.poll(quit).toContain(reply)
      expect(await quit()).toContain('Final round')
    }

    await expect(await reopen(page, 'Final round')).toContainText([question])
    await expect(answer(page).locator('.prose')).toHaveText(reply)
    await expect(toast(page)).toBeHidden()
  })

for (const failure of ['crash', 'reload'])
  test(`a ${failure} during a call is recovered into History`, async ({ page, context }) => {
    await listen(page, 'Interrupted call')
    await hearAndAnswer(page)
    await hear(page, 'We use one for the session cache.')
    await expect(insights(page).locator('.heard')).toContainText('session cache')

    if (failure === 'reload') await page.reload()
    else {
      await page.goto('chrome://crash').catch(() => {})
      page = await context.newPage()
      await page.goto('/')
    }
    await expect(toast(page)).toContainText('Your last session was interrupted. It is saved in History.')
    await expect(await reopen(page, 'Interrupted call')).toContainText([question, 'session cache'])
    await expect(answer(page).locator('.prose')).toHaveText(reply)
    await expect(toast(page)).toBeHidden()
  })

// Two windows of the Chrome version share this storage code.
test('a second tab and the first keep each other’s sessions in History', async ({ page, context }) => {
  await listen(page, 'First call')
  await hear(page, 'We start with the budget.')
  await expect(insights(page).locator('.heard')).toContainText('budget')
  const second = await context.newPage()
  await listen(second, 'Second call')
  await hear(second, 'We start with the roadmap.')
  await button(second, 'End session').click()
  await expect(toast(second)).toContainText('Session saved in History.')
  await hear(page, 'Then we discuss hiring.')
  await button(page, 'End session').click()
  await expect(toast(page)).toContainText('Session saved in History.')

  await expect(await reopen(page, 'First call')).toContainText(['budget', 'hiring'])
  await expect(await reopen(second, 'Second call')).toContainText(['roadmap'])
})

test('a line typed while paused is kept and answered, and speech is not', async ({ page }) => {
  await listen(page, 'Paused call')
  await button(page, 'Pause').click()
  await expect(insights(page)).toContainText('Capture paused')
  await hear(page, 'What is a private question?')
  await button(page, 'Add a line').click()
  const dialog = page.getByRole('dialog', { name: 'Add transcript line' })
  await dialog.getByLabel('Transcript').fill(question)
  await button(page, 'Add line').click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => asked(page)).toEqual([question])
  await finish(page)
  await button(page, 'Show transcript').click()
  await expect(insights(page).locator('.line')).toContainText([question])
})

test('capture lost during an answer finishes the answer and keeps the reason on screen', async ({
  page,
}) => {
  await page.clock.install()
  await listen(page, 'Dropped call')
  await hear(page, question)
  await expect.poll(() => asked(page)).toEqual([question])
  await write(page, { delta: reply.slice(0, 20) })
  await expect(answer(page).locator('.prose')).toHaveText(reply.slice(0, 20).trim())
  await capture(page, { type: 'interim', text: 'and the thing we' })
  await expect(insights(page).locator('.heard')).toHaveText('and the thing we')
  await capture(page, { type: 'warning', text: 'Could not resume capture.' }, { type: 'ended' })
  await expect(toast(page)).toContainText('Could not resume capture. Thinkly is no longer listening.')
  await expect(button(page, 'Start live session')).toBeVisible()

  await finish(page, reply.slice(20))
  // Someone in a call may not look at the overlay for a while.
  await page.clock.fastForward(10000)
  await expect(toast(page)).toContainText('no longer listening')
  await expect(await reopen(page, 'Dropped call')).toContainText([question, 'and the thing we'])
  await expect(answer(page).locator('.prose')).toHaveText(reply)
})

test('full storage keeps the session, says so, and saves it once there is room', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const old = { id: 'old', title: 'Old call', lines: [{ text: 'x'.repeat(10000) }] }
    localStorage.setItem('thinkly.history', JSON.stringify([old]))
    // Fill the real quota to the last character.
    let filler = ''
    for (let size = 2 ** 22; size >= 1; size /= 2)
      try {
        localStorage.setItem('filler', filler + 'x'.repeat(size))
        filler += 'x'.repeat(size)
      } catch {
        // This much no longer fits.
      }
  })
  await page.reload()
  const full = 'Storage is full or unavailable. Export the session or delete old ones to keep a copy.'
  await listen(page, 'Unsaved call')
  await hear(page, question)
  await expect(toast(page)).toContainText(full)
  await button(page, 'Dismiss').click()
  await expect.poll(() => asked(page)).toEqual([question])
  await finish(page)
  await button(page, 'End session').click()
  await expect(toast(page)).toContainText(full)
  await expect(toast(page).getByRole('button', { name: 'Export' })).toBeVisible()
  await expect(answer(page).locator('.prose')).toHaveText(reply)

  await toast(page).getByRole('button', { name: 'History' }).click()
  await expect(history(page)).toContainText('Unsaved call')
  const old = history(page).locator('.historyItem', { hasText: 'Old call' })
  await old.getByTitle('Delete session').click()
  await old.getByRole('button', { name: 'Delete?' }).click()
  await expect(old).toHaveCount(0)
  await expect(await reopen(page, 'Unsaved call')).toContainText([question])
  await expect(answer(page).locator('.prose')).toHaveText(reply)
})

test('two successive deletions free enough space without restoring the first call', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const old = ['First old call', 'Second old call'].map((title, i) => ({
      id: 'old-' + i,
      title,
      lines: [{ text: 'x'.repeat(1350) }],
    }))
    localStorage.setItem('thinkly.history', JSON.stringify(old))
    // Both old calls fit, as does the new one alone. The new call cannot
    // coexist with either old call, even after giving up its autosave.
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('thinkly.active.') || (key === 'thinkly.history' && value.length > 3200))
        throw new DOMException('Storage full', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  const note = 'We reviewed the migration plan. ' + 'x'.repeat(2100)
  await listen(page, 'New call')
  await hear(page, note)
  await button(page, 'End session').click()
  await expect(toast(page)).toContainText('Storage is full')
  await toast(page).getByRole('button', { name: 'History' }).click()
  for (const title of ['First old call', 'Second old call']) {
    const row = history(page).locator('.historyItem', { hasText: title })
    await row.getByTitle('Delete session').click()
    await row.getByRole('button', { name: 'Delete?', exact: true }).click()
    await expect(row).toHaveCount(0)
    await expect(history(page)).toContainText('New call')
  }
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem('thinkly.history')!).map((s: { title: string }) => s.title),
      ),
    )
    .toEqual(['New call'])
  await expect(await reopen(page, 'New call')).toContainText([note])
})

test('the storage warning exports the recovered session when History is full', async ({ page }) => {
  await page.addInitScript(() => {
    const call = { id: 'recovered', title: 'Recovered round', lines: [{ text: 'We discussed caching.' }] }
    localStorage.setItem('thinkly.active.recovered', JSON.stringify(call))
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'thinkly.history') throw new DOMException('Storage full', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await page.goto('/')
  await expect(toast(page)).toContainText('Storage is full')
  await toast(page).getByRole('button', { name: 'Export', exact: true }).click()
  await expect
    .poll(async () => (await posted(page)).filter((event) => event.op === 'export').map((e) => e.name))
    .toEqual(['Recovered round.md'])
})

test('renaming an open archived call keeps the answer added in another tab', async ({ page, context }) => {
  await listen(page, 'Shared round')
  await hear(page, 'We discussed caching.')
  await button(page, 'End session').click()
  await expect(toast(page)).toContainText('Session saved in History.')
  const second = await context.newPage()
  await second.goto('/')
  await button(second, 'More options').click()
  await button(second, 'History').click()
  await history(second)
    .getByRole('button', { name: /Shared round/ })
    .click()
  await expect(second.getByTitle('Start live session')).toBeVisible()

  await button(page, 'Ask AI').click()
  const composer = page.getByLabel('Ask Thinkly')
  await composer.fill(question)
  await composer.press('Enter')
  await expect.poll(() => asked(page)).toEqual([question])
  await finish(page)
  const stored = () => second.evaluate(() => localStorage.getItem('thinkly.history'))
  await expect.poll(stored).toContain(reply)

  await button(second, 'More options').click()
  await second.getByTitle('Rename session').click()
  const title = second.getByLabel('Session title')
  await title.fill('Renamed round')
  await title.press('Enter')
  await expect.poll(stored).toContain('Renamed round')
  await expect(await reopen(second, 'Renamed round')).toContainText(['We discussed caching.'])
  await expect(answer(second).locator('.prose')).toHaveText(reply)
})

for (const moment of ['before it is sent', 'while it is being answered'])
  test(`a suggestion clicked ${moment} does not lose the question`, async ({ page }) => {
    const suggestion = 'Suggest follow-up questions'
    await page.clock.install()
    await listen(page, 'Quick click')
    // Questions wait a few milliseconds for more speech. Stop the clock there.
    const sent = moment === 'before it is sent' ? [] : [question]
    if (!sent.length) await page.clock.pauseAt(Date.now() + 60000)
    await hear(page, question)
    await expect(insights(page).locator('.heard')).toHaveText(question)
    await expect.poll(() => asked(page)).toEqual(sent)
    await button(page, suggestion).click()
    await expect.poll(() => asked(page)).toEqual([...sent, suggestion])
    await page.clock.resume()
    await write(page, { delta: 'Ask how the team plans its roadmap.' }, { done: true })
    await expect.poll(() => asked(page)).toEqual([...sent, suggestion, question])
    await finish(page)
    await expect(answer(page).locator('h3')).toHaveText(question)
  })

test('questions asked in quick succession are all answered', async ({ page }) => {
  await page.clock.install()
  await listen(page, 'Rapid fire')
  await hear(page, 'What is your biggest weakness?', 'Why are you leaving your job?')
  const first = 'What is your biggest weakness? Why are you leaving your job?'
  await expect.poll(() => asked(page)).toEqual([first])
  await write(page, { delta: 'I used to take on too much.' })
  await expect(answer(page).locator('.prose')).toHaveText('I used to take on too much.')
  // The user is already reading this one out, so later questions wait for it.
  for (const next of ['What is a queue?', 'What is a stack?']) {
    await hear(page, next)
    await expect(insights(page).locator('.heard')).toHaveText(next)
    await page.clock.fastForward(1000)
  }
  expect(await asked(page)).toEqual([first])
  await write(page, { delta: ' Now I ask for help early.' }, { done: true })
  await expect.poll(() => asked(page)).toEqual([first, 'What is a queue? What is a stack?'])
  await expect(answer(page).locator('.earlier')).toHaveText(
    'I used to take on too much. Now I ask for help early.',
  )
  await finish(page)
})

test('two live tabs retain independent crash copies without spurious recovery', async ({
  page,
  context,
}) => {
  await listen(page, 'First active call')
  await hear(page, 'We use two release channels.')
  const copies = (p: Page) =>
    p.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith('thinkly.active.'))
        .map((key) => JSON.parse(localStorage.getItem(key)!).title)
        .sort(),
    )
  await expect.poll(() => copies(page)).toEqual(['First active call'])
  const second = await context.newPage()
  await second.goto('/')
  await expect(button(second, 'Start live session')).toBeVisible()
  await second.waitForTimeout(480)
  await expect(toast(second)).toBeHidden()
  await listen(second, 'Second active call')
  await hear(second, 'We are discussing launch plans.')
  await expect.poll(() => copies(page)).toEqual(['First active call', 'Second active call'])
  await button(second, 'End session').click()
  await expect.poll(() => copies(second)).toEqual(['First active call'])
  await page.reload()
  await expect(toast(page)).toContainText('last session was interrupted')
  await expect.poll(() => copies(second)).toEqual([])
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('thinkly.history')!))
  expect(saved.map((s: { title: string }) => s.title).sort()).toEqual([
    'First active call',
    'Second active call',
  ])
})

for (const ended of [false, true])
  test(
    'failed save stops quit and permits retry ' + (ended ? 'after end' : 'during a call'),
    async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.goto('/')
      await page.evaluate(() => {
        const original = Storage.prototype.setItem
        Storage.prototype.setItem = function (k, v) {
          if (k === 'thinkly.history' || k.startsWith('thinkly.active'))
            throw new DOMException('Storage full', 'QuotaExceededError')
          return original.call(this, k, v)
        }
        Object.assign(window, {
          freeSpace: () => {
            Storage.prototype.setItem = original
          },
        })
      })
      await listen(page, 'Must keep this call')
      await hearAndAnswer(page)
      if (ended) await button(page, 'End session').click()
      await expect(toast(page)).toContainText('Storage is full')
      await button(page, 'More options').click()
      await button(page, 'Quit Thinkly').click()
      const prompt = page.getByRole('dialog', { name: 'Unsaved sessions' })
      await expect(prompt).toBeVisible()
      await prompt.getByRole('button', { name: /Export Must keep/ }).click()
      expect((await posted(page)).some((x) => x.op === 'export')).toBe(true)
      await button(page, 'Keep open').click()
      expect(await page.evaluate(() => (window as any).thinklyPrepareQuit())).toBe(false)
      expect((await posted(page)).some((x) => x.op === 'quit')).toBe(false)
      await button(page, 'More options').click()
      await button(page, 'Quit Thinkly').click()
      await page.evaluate(() => (window as any).freeSpace())
      await button(page, 'Retry save and quit').click()
      await expect
        .poll(async () => (await posted(page)).find((x) => x.op === 'quit')?.history)
        .toContain(reply)
      expect(await page.evaluate(() => (window as any).thinklyPrepareQuit())).toBe(true)
    },
  )

test('a record without an id remains unique when storage is unavailable', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() =>
    localStorage.setItem(
      'thinkly.history',
      JSON.stringify([{ title: 'Older interview', lines: [{ text: 'Old note' }] }]),
    ),
  )
  await page.addInitScript(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException('Storage full', 'QuotaExceededError')
    }
  })
  await page.reload()
  await listen(page, 'New interview')
  await hear(page, 'We ran a small trial.')
  await button(page, 'End session').click()
  await button(page, 'More options').click()
  await button(page, 'History').click()
  await expect(history(page).getByRole('button', { name: /Older interview/ })).toHaveCount(1)
  await expect(history(page).getByRole('button', { name: /New interview/ })).toHaveCount(1)
})

test('two-part questions and changed constraints survive automatic detection', async ({ page }) => {
  await listen(page, 'Context')
  const first = 'What are microservices, and when would you not use them?'
  await hear(page, first)
  await expect.poll(() => asked(page)).toEqual([first])
  await finish(page)
  await hear(page, 'How would you do that?')
  await expect.poll(() => asked(page)).toHaveLength(2)
  await finish(page)
  await hear(page, 'And in production, how would you do that?')
  await expect.poll(async () => (await asked(page))[2]).toMatch(/in production, how would you do that/i)
  await finish(page)
  await hear(page, 'Will you need any sponsorship now or in the future?')
  await expect.poll(async () => (await asked(page))[3]).toMatch(/sponsorship/)
  await button(page, 'End session').click()
})

test('a side remark never interrupts streaming or replaces the answer afterwards', async ({ page }) => {
  await page.clock.install()
  await listen(page, 'Side remarks')
  const prompt = 'How would you design a rate limiter?'
  await hear(page, prompt)
  await expect.poll(() => asked(page)).toEqual([prompt])
  await write(page, { delta: reply.slice(0, 30) })
  await expect(answer(page).locator('.prose')).toContainText('A hash map')
  await hear(page, 'And take your time.')
  await page.clock.fastForward(500)
  expect(await asked(page)).toEqual([prompt])
  await finish(page, reply.slice(30))
  for (const remark of [
    'That question is a bit broad.',
    'In the meantime I will share my screen.',
    "There's no right answer, I just want to see how you think.",
    'Let me briefly explain how this interview will work.',
  ]) {
    await hear(page, remark)
    await page.clock.fastForward(1800)
    expect(await asked(page)).toEqual([prompt])
    await expect(answer(page).locator('.prose')).toHaveText(reply)
  }
  await button(page, 'End session').click()
})

for (const floating of [false, true])
  test(
    'new pending question separates a long previous answer ' + (floating ? 'detached' : 'split'),
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1528, height: 470 })
      await listen(page, 'Scrolling')
      let target = page
      if (floating) {
        await page.evaluate(() =>
          window.dispatchEvent(new CustomEvent('thinkly-capture', { detail: { type: 'ended' } })),
        )
        // The Mac bridge intentionally has no popups. Use the browser version
        // with the same scripted answer stream and the native Chrome popup.
        await page.addInitScript(() => {
          delete (window as any).webkit
        })
        await page.reload()
        await button(page, 'Start live session').click()
        await page.getByRole('button', { name: /Text only/ }).click()
        await button(page, 'Start session').click()
        await button(page, 'More options').click()
        const opened = context.waitForEvent('page')
        await button(page, 'Open on right edge').click()
        target = await opened
      }
      const send = async (q: string) => {
        if (!floating) return hear(page, q)
        await button(target, 'Ask AI').click()
        await target.locator('textarea').fill(q)
        await target.locator('textarea').press('Enter')
      }
      await send(question)
      await expect.poll(() => asked(page)).toEqual([question])
      const long = 'Old reply, with a long explanation.\n'.repeat(70)
      await write(page, { delta: long }, { done: true })
      const panel = answer(target)
      await expect(panel.locator('.trace')).toHaveCount(1)
      await panel.locator('.answerView').evaluate((el) => (el.scrollTop = el.scrollHeight / 2))
      const next = 'Why did you leave your last job?'
      await send(next)
      await expect(panel.locator('h3')).toHaveText(next)
      await expect(panel.locator('.progress')).toBeInViewport()
      await expect(panel.locator('.earlier')).toBeHidden()
      await expect(panel.locator('.prose')).toHaveCount(0)
      await write(page, { delta: '```python\nif ready:\n    submit()\n```' }, { done: true })
      await expect(panel.locator('.prose code')).toHaveText('if ready:\n    submit()')
      expect(await panel.locator('.prose code').textContent()).toBe('if ready:\n    submit()')
      await button(page, 'End session').click()
    },
  )

test('a spoken greeting split into two lines produces no request before the first question', async ({
  page,
}) => {
  await listen(page, 'Opening')
  await hear(page, 'Hi, thanks for making the time today.')
  await hear(page, "I read through your resume and I'm excited to chat.")
  await expect(insights(page).locator('.heard')).toContainText('excited to chat')
  await page.waitForTimeout(3400)
  expect(await asked(page)).toEqual([])
  await hearAndAnswer(page)
  await button(page, 'End session').click()
})
