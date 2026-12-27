// Local WebRTC peers, real browser tab capture, real speech recognition, and an
// isolated floating window. Only --live submits the test slides to ChatGPT.
import assert from 'node:assert/strict'
import { joinCall, shareMeeting, virtualMeeting } from './virtual-meeting.mjs'

const live = process.argv.includes('--live')
const port = Number(process.env.PORT || 5173)
assert(Number.isInteger(port) && port > 0 && port <= 65535)
const url = 'http://127.0.0.1:' + port
// Every slide has its own background, so an outdated screen image is caught
// without a model. `answer` lists what the reply must mention.
const slides = [
  { color: [23, 33, 52], lines: ['Project Marigold', 'Completion 73%'] },
  { color: [96, 30, 40], lines: ['Project Marigold', 'Completion 91%'] },
]
const turns = [
  {
    say: 'What is the project name and completion percentage on this slide?',
    question: /project.*(completion|percent)/i,
    slide: 0,
    answer: [/marigold/i, /73/],
    stub: 'Project Marigold, 73%',
  },
  {
    say: 'What is the new completion percentage on the screen?',
    question: /new.*(completion|percent)/i,
    slide: 1,
    answer: [/91/],
    stub: '91%',
  },
  // Asked without a pause, so the recognizer must not lose its first words.
  {
    say: 'How much work is left on this project?',
    question: /^how much work.*(left|project)/i,
    slide: 1,
    answer: [/\b9\b|nine/i],
    stub: 'About 9% is left.',
  },
]
const whilePaused = 'Can you tell me about your background?'

// The background beside the text of the slide that was sent. Node cannot decode a JPEG.
function slideColor(source, image) {
  return source.evaluate(async (image) => {
    const bitmap = await createImageBitmap(await (await fetch(image)).blob())
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const { data } = ctx.getImageData(Math.floor(bitmap.width * 0.85), Math.floor(bitmap.height / 2), 1, 1)
    return Array.from(data).slice(0, 3)
  }, image)
}
// Video encoding shifts colors slightly.
const shows = (color, slide) => color.every((value, i) => Math.abs(value - slides[slide].color[i]) < 30)

await virtualMeeting(async ({ page, source }) => {
  const call = await joinCall(source, [...turns.map((t) => t.say), whilePaused], slides)
  console.log('Two local peers connected. Receiving video and audio.')
  const preset = 'Interview · GPT-6.3-Astra · Medium · Fast'
  if (!live)
    await page.route(url + '/api/status', (route) =>
      route.fulfill({
        json: {
          version: 2,
          providers: [{ id: 'codex', name: 'ChatGPT', available: true, detail: preset }],
        },
      }),
    )
  const ready = page.waitForResponse(url + '/api/status')
  await page.goto(url)
  const { providers } = await (await ready).json()
  assert(providers.some((p) => p.id === 'codex' && p.available && p.detail === preset))
  page.on('pageerror', (e) => console.log(e.message))
  await page.bringToFront()
  const toolbar = page.getByRole('region', { name: 'Thinkly toolbar' })
  await toolbar.getByRole('button', { name: 'Start live session' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /Meeting tab with audio/ }).click()
  for (const name of [/Auto-answer questions/, /Include a screen image/, /Float answers/]) {
    assert.equal(await dialog.getByRole('switch', { name }).getAttribute('aria-checked'), 'true')
  }
  const sent = []
  let blocked = false
  let turn = -1
  await page.route(url + '/api/answer', async (route) => {
    const { profile, question, transcript, history, provider, mode, image } = route.request().postDataJSON()
    const at = Date.now()
    const jpeg = image?.startsWith('data:image/jpeg;base64,/9j/')
    const color = jpeg && (await slideColor(source, image).catch(() => null))
    const lines = transcript.split('\n')
    const earlier = turns.slice(0, turn).flatMap((t) => t.answer)
    if (
      turn !== sent.length ||
      !turns[turn]?.question.test(question) ||
      profile ||
      provider !== 'codex' ||
      mode !== 'Interview' ||
      lines.length !== turn + 1 ||
      !lines.every((s, i) => s.startsWith('Them: ') && turns[i].question.test(s.slice(6))) ||
      (turn === 0 ? history : !earlier.every((pattern) => pattern.test(history))) ||
      !color ||
      !shows(color, turns[turn].slide) ||
      image.length >= 1000000
    ) {
      console.error('Unexpected request or wrong image/history', { turn, question, lines, color })
      blocked = true
      return route.abort()
    }
    sent.push({ question, at })
    console.log('Detected', question)
    if (live) return route.continue()
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: JSON.stringify({ delta: turns[turn].stub }) + '\n{"done":true}\n',
    })
  })
  await shareMeeting(page)
  for (const [i, { answer: expected }] of turns.entries()) {
    if (i === 1) {
      turn = -1
      await toolbar.getByRole('button', { name: 'Pause' }).click()
      assert(await page.evaluate(() => testInput.getTracks().every((t) => !t.enabled)))
      await call.show(1)
      await call.say(turns.length)
      await page.waitForTimeout(1000)
      assert.equal(sent.length, 1)
      assert(!blocked)
      await toolbar.getByRole('button', { name: 'Resume' }).click()
      await toolbar.getByTitle('Listening', { exact: true }).waitFor({ timeout: 15000 })
      console.log('Ignored speech during pause. Resumed with the second slide.')
    }
    turn = i
    await page.waitForTimeout(2000)
    const speechEnd = await call.say(i)
    const waitForPanel = async (complete) => {
      const handle = await page.waitForFunction(
        ({ complete, previous }) => {
          const panel = window.documentPictureInPicture.window?.document.querySelector('.response')
          const question = panel?.querySelector('h3')?.textContent
          const prose = panel?.querySelector('.answerView .prose')
          const trace = panel?.querySelector('.trace')?.innerText
          if (
            !question ||
            question === previous ||
            !prose?.innerText.trim() ||
            prose.getBoundingClientRect().width === 0 ||
            (complete && !trace)
          )
            return false
          return {
            at: Date.now(),
            question,
            text: prose.innerText,
            trace,
            fallback: !!panel.querySelector('.warning'),
          }
        },
        { complete, previous: sent[i - 1]?.question },
        { timeout: 22000 },
      )
      return handle.jsonValue()
    }
    const first = await waitForPanel(false)
    const answer = await waitForPanel(true)
    assert(!blocked)
    assert.equal(answer.question, sent[i].question)
    assert(!answer.fallback, 'Unexpected local fallback')
    assert.match(answer.trace, /ChatGPT/)
    for (const pattern of expected) assert.match(answer.text, pattern)
    console.log(live ? 'ChatGPT' : 'Stub', 'turn', i + 1, 'from end of speech (ms)', {
      request: sent[i].at - speechEnd,
      first: first.at - speechEnd,
      complete: answer.at - speechEnd,
    })
    assert(answer.at - speechEnd <= 20000)
    assert.equal(sent.length, i + 1)
  }
  await toolbar.getByRole('button', { name: 'End session' }).click()
  await page.waitForFunction(
    () =>
      testInput.getTracks().every((t) => t.readyState === 'ended') &&
      (!window.documentPictureInPicture.window || window.documentPictureInPicture.window.closed),
  )
  const stats = await call.close()
  assert(stats.some((s) => s.kind === 'audio' && s.packetsReceived && s.totalAudioEnergy > 0))
  assert(stats.some((s) => s.kind === 'video' && s.framesDecoded > 1))
  assert(!blocked)
  console.log('Tracks released. Verified inbound RTP', stats)
})
