// Opt-in check. Start the Thinkly server, then run "node tests/live-check.mjs".
// Sends one generated question and a synthetic tab image through signed-in ChatGPT.
import assert from 'node:assert/strict'
import { shareMeeting, virtualMeeting } from './virtual-meeting.mjs'

const port = Number(process.env.PORT || 5173)
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid PORT')
const url = 'http://127.0.0.1:' + port
const preset = 'Interview · GPT-6.3-Astra · Medium · Fast'

await virtualMeeting(async ({ page, speak }) => {
  const ready = page.waitForResponse(url + '/api/status')
  await page.goto(url)
  const status = await ready
  assert(status.ok(), 'Thinkly status endpoint failed')
  const { providers } = await status.json()
  const account = providers.find((p) => p.id === 'codex')
  assert(account?.available, 'Sign in with ChatGPT via Codex first.')
  assert.equal(account.name, 'ChatGPT')
  assert.equal(account.detail, preset)
  const toolbar = page.getByRole('region', { name: 'Thinkly toolbar' })
  const more = toolbar.getByRole('button', { name: 'More options' })
  await more.click()
  await toolbar.locator('.engine').filter({ hasText: 'ChatGPT' }).waitFor()
  assert.equal(await toolbar.locator('.modelHint').textContent(), preset.replace('Interview · ', ''))
  console.log('Connected to ChatGPT with', account.detail)
  await more.click()

  await toolbar.getByRole('button', { name: 'Start live session' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /Meeting tab with audio/ }).click()
  const floating = dialog.getByRole('switch', { name: 'Float answers over the call' })
  assert.equal(await floating.getAttribute('aria-checked'), 'true', 'Expected floating answers by default')
  for (const name of [/Auto-answer questions/, /Include a screen image/]) {
    const toggle = dialog.getByRole('switch', { name })
    if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click()
  }

  let sentAt = 0
  let expectedQuestion = ''
  let blocked = 0
  await page.route(url + '/api/answer', async (route) => {
    const { provider, mode, profile, history, question, transcript, image } = route.request().postDataJSON()
    if (
      sentAt ||
      provider !== 'codex' ||
      mode !== 'Interview' ||
      profile ||
      history ||
      !/explain.*approach.*project/i.test(question) ||
      !/^Them: .*approach.*project[^\n]*$/i.test(transcript) ||
      !image?.startsWith('data:image/jpeg;base64,/9j/') ||
      image.length >= 1_000_000
    ) {
      blocked++
      console.error('Blocked an unexpected request or missing synthetic tab image.')
      return route.abort()
    }
    sentAt = Date.now()
    expectedQuestion = question
    console.log('Sending the generated question with a', image.length, 'character JPEG data URL.')
    return route.continue()
  })

  await shareMeeting(page)
  const end = toolbar.getByRole('button', { name: 'End session' })
  // Use the live media tracks and actual Document PiP window. The main page
  // shows captured frames only when the user explicitly requests a preview.
  await page.waitForFunction(() => {
    const child = window.documentPictureInPicture?.window
    const stream = window.testInput
    return (
      stream?.active &&
      stream.getVideoTracks()[0]?.getSettings().displaySurface === 'browser' &&
      stream.getAudioTracks().length > 0 &&
      stream.getTracks().every((track) => track.readyState === 'live' && track.enabled) &&
      child &&
      !child.closed &&
      child.innerWidth === 406 &&
      child.document.querySelector('.response .audioStatus')?.textContent.trim() === 'Listening'
    )
  })
  assert.equal(await page.locator('.response').count(), 0)
  console.log('Chrome tab audio and screen are live with the 406px floating assistant.')

  const speechEnd = await speak()
  const firstVisible = await page.waitForFunction(
    () => {
      const prose = window.documentPictureInPicture.window?.document.querySelector(
        '.response .answerView .prose',
      )
      return prose && prose.getBoundingClientRect().width > 0 && prose.innerText.trim() && Date.now()
    },
    null,
    { timeout: 25_000 },
  )
  const first = (await firstVisible.jsonValue()) - speechEnd
  const answer = await page.waitForFunction(
    () => {
      const child = window.documentPictureInPicture.window
      const panel = child?.document.querySelector('.response')
      const trace = panel?.querySelector('.answerView .trace')?.innerText
      if (!trace) return false
      const controls = Array.from(panel.querySelectorAll('.floatingTools button'))
      const rects = controls.map((button) => button.getBoundingClientRect())
      return {
        completedAt: Date.now(),
        question: panel.querySelector('h3')?.textContent,
        trace,
        text: panel.querySelector('.answerView .prose')?.innerText || '',
        warning: Array.from(panel.querySelectorAll('.warning'), (el) => el.innerText),
        status: panel.querySelector('.audioStatus')?.textContent.trim(),
        width: child.innerWidth,
        controls: controls.map((button) => button.textContent.trim()),
        fits:
          child.document.documentElement.scrollWidth <= child.innerWidth &&
          rects.every(
            (rect) =>
              rect.width > 0 &&
              rect.height > 0 &&
              rect.left >= 0 &&
              rect.right <= child.innerWidth + 1 &&
              rect.bottom <= child.innerHeight + 1,
          ),
      }
    },
    null,
    { timeout: 21_000 },
  )
  const result = await answer.jsonValue()
  const duration = result.completedAt - speechEnd
  assert.equal(await page.locator('.response').count(), 0)
  await toolbar.getByTitle('Listening', { exact: true }).waitFor()
  await end.click()
  await page.waitForFunction(
    () => !window.documentPictureInPicture.window || window.documentPictureInPicture.window.closed,
  )
  assert(await page.evaluate(() => testInput.getTracks().every((track) => track.readyState === 'ended')))
  assert(sentAt, 'No automatic request was made')
  assert.equal(blocked, 0, 'Unexpected additional or invalid answer request')
  assert.equal(result.width, 406)
  assert(result.fits, 'The floating controls must fit the narrow panel')
  assert.deepEqual(result.controls, ['Ask AI', 'Read screen', 'Pause', 'End session'])
  assert.equal(result.status, 'Listening')
  assert.equal(result.question, expectedQuestion)
  assert.deepEqual(result.warning, [], 'Expected ChatGPT, got a fallback. ' + result.warning.join(' '))
  assert.match(result.trace, /ChatGPT/)
  assert.match(
    result.text,
    /flashcard|spaced|repetit|review|difficult words|memor|recall|vocabulary/i,
    'Answer did not reference the synthetic screen',
  )
  console.log(
    result.trace,
    '· request',
    Math.round(sentAt - speechEnd),
    'ms · first response',
    Math.round(first),
    'ms · complete',
    Math.round(duration),
    'ms from end of speech',
  )
  console.log(result.text)
  assert(first >= 0 && first <= duration, 'Unexpected first response timing')
  assert(duration <= 20_000, 'The answer exceeded the 20-second target')
})
