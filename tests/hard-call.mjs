// Four short interviews that are harder than interview-call.mjs: small talk to
// ignore, questions split by a pause, follow-ups and prompts without a question
// mark. Real WebRTC media, tab capture, Chrome speech recognition and ChatGPT.
// Nothing is stubbed, so it needs a signed-in Codex CLI and uses the account.
//   npm run build && node tests/hard-call.mjs            all four, one after another
//   npm run build && node tests/hard-call.mjs technical  only that one
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { joinCall, shareMeeting, virtualMeeting } from './virtual-meeting.mjs'

// say    what the interviewer says, in parts separated by `gap` ms of silence
// ask    what the detected question must contain, or null if Thinkly must stay quiet
// need   what the request must also contain, in the question or the transcript
const calls = {
  opening: [
    {
      say: ["Hi, thanks for making the time today. I read through your resume and I'm excited to chat."],
      ask: null,
    },
    {
      say: ['So to start off, tell me a little bit about yourself and what brought you here.'],
      ask: /about yourself/i,
    },
    {
      say: [
        "That's great. I'd like to understand how you handle conflict. Tell me about a time you disagreed with your manager.",
      ],
      ask: /disagreed/i,
    },
  ],
  split: [
    {
      say: ["Let's say you have two deadlines on the same day.", 'How would you prioritize them?'],
      gap: 1300,
      ask: /priorit/i,
      need: /(two|2) deadlines/i,
    },
    { say: ["We're a team of about twelve people, based mostly in Austin."], ask: null },
    { say: ["I'm curious what your biggest weakness is."], ask: /weakness/i },
    { say: ['Why do you want to work here?', 'Take your time.'], gap: 1500, ask: /work here/i },
  ],
  technical: [
    {
      say: ['Imagine you have a very large list of numbers. How would you find the ten biggest ones?'],
      ask: /biggest|ten|10/i,
      need: /large list/i,
    },
    { say: ['And the time complexity of that?'], ask: /complexity/i },
    {
      say: [
        'Walk me through how you would design a URL shortener, including the database, and how you would scale it.',
      ],
      ask: /shortener/i,
      need: /scale/i,
    },
  ],
  unusual: [
    { say: ["Let's design a chat application."], ask: /chat/i },
    { say: ['Okay, makes sense. Let me tell you a little more about the role.'], ask: null },
    { say: ['Honestly, I am not convinced that would hold up with a million users.'], ask: /million/i },
    { say: ['Any regrets about leaving your last job?'], ask: /regrets/i },
  ],
}
const slides = [{ color: [23, 33, 52], lines: ['Interviewer camera'] }]
const answerLimit = 20000

/** Start a separate Thinkly server on a free port. */
async function startServer() {
  const root = join(import.meta.dirname, '..')
  assert(existsSync(join(root, 'dist/index.html')), 'Run "npm run build" first.')
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  probe.close()
  const server = spawn(process.execPath, ['--env-file-if-exists=.env', 'server/index.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  // Never leave it running, even after Control-C.
  process.once('exit', () => server.kill())
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(1))
  return { server, stopped: once(server, 'exit'), url: 'http://127.0.0.1:' + port }
}

/** The first sign-in check after a Codex update can take a while. */
async function waitForChatGPT({ server, url }) {
  let detail = 'The server did not start.'
  const limit = Date.now() + 45000
  while (server.exitCode === null && Date.now() < limit) {
    try {
      const response = await fetch(url + '/api/status', { headers: { 'x-thinkly': '1' } })
      const account = (await response.json()).providers.find((p) => p.id === 'codex')
      if (account.available) return
      detail = account.detail
    } catch {
      // Not listening yet.
    }
    await sleep(500)
  }
  throw new Error('ChatGPT is not ready. ' + detail)
}

/** What the answer panel shows now, in the floating window if it is open. */
const readPanel = (page) =>
  page.evaluate(() => {
    const { document } = window.documentPictureInPicture?.window ?? window
    const text = (selector) => document.querySelector('.response ' + selector)?.innerText.trim() ?? ''
    return {
      question: document.querySelector('.response h3')?.textContent ?? '',
      answer: text('.answerView .prose'),
      trace: text('.answerView .trace'),
      warning: text('.answerView .warning'),
    }
  })

async function stayQuiet(page, before, asked) {
  await page.waitForTimeout(5500)
  // Thinkly may ask the model whether small talk needs a reply. Wait for its verdict.
  await Promise.all(asked().map(async ({ request }) => (await request.response())?.finished()))
  await page.waitForTimeout(200)
  const { question } = await readPanel(page)
  return question === before.question ? {} : { problem: 'answered small talk' }
}

async function getAnswer(page, turn, end, asked) {
  let first
  while (Date.now() < end + answerLimit) {
    await page.waitForTimeout(100)
    const request = asked().findLast(({ question }) => turn.ask.test(question))
    const panel = await readPanel(page)
    if (!request || panel.question !== request.question || !panel.answer) continue
    first ??= Date.now() - end
    if (!panel.trace) continue
    const result = { first, done: Date.now() - end, answer: panel.answer }
    if (panel.warning || !panel.trace.includes('ChatGPT'))
      result.problem = 'not from ChatGPT. ' + (panel.warning || panel.trace)
    else if (turn.need && !turn.need.test(request.question + '\n' + request.transcript))
      result.problem = 'the request left out ' + turn.need
    return result
  }
  return { problem: asked().length ? 'no finished answer in time' : 'nothing was asked' }
}

const seconds = (ms) => (ms / 1000).toFixed(1) + ' s'
function report({ say }, { problem, first, done, answer }, asked) {
  const reply =
    answer &&
    `first words ${seconds(first)}, done ${seconds(done)}: ${answer.replace(/\s+/g, ' ').slice(0, 120)}`
  const questions = 'asked ' + JSON.stringify(asked().map((s) => s.question))
  const outcome = problem
    ? [problem, questions, reply].filter(Boolean).join(' · ')
    : reply || 'stayed quiet'
  console.log(`${problem ? 'FAIL' : 'OK  '} ${JSON.stringify(say.join(' … '))} → ${outcome}`)
}

/** Hold one call and return the result of every turn. */
async function hold(name, url) {
  const script = calls[name]
  const results = []
  console.log('\n' + name)
  await virtualMeeting(async ({ page, source }) => {
    const call = await joinCall(
      source,
      script.flatMap((turn) => turn.say),
      slides,
    )
    await page.goto(url)
    const sent = []
    page.on('request', (request) => {
      if (request.url() === url + '/api/answer') sent.push({ request, ...request.postDataJSON() })
    })
    await page.bringToFront()
    const toolbar = page.getByRole('region', { name: 'Thinkly toolbar' })
    await toolbar.getByRole('button', { name: 'Start live session' }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Meeting tab with audio/ })
      .click()
    await shareMeeting(page)
    let phrase = 0
    for (const turn of script) {
      // Give the recognizer time to start, as a person would.
      await page.waitForTimeout(1200)
      const before = await readPanel(page)
      const count = sent.length
      const asked = () => sent.slice(count)
      let end
      for (const i of turn.say.keys()) {
        if (i) await page.waitForTimeout(turn.gap)
        end = await call.say(phrase++)
      }
      const result = turn.ask
        ? await getAnswer(page, turn, end, asked)
        : await stayQuiet(page, before, asked)
      results.push(result)
      report(turn, result, asked)
    }
    await toolbar.getByRole('button', { name: 'End session' }).click()
    if (results.some((r) => r.problem)) {
      await toolbar.getByRole('button', { name: 'Start live session' }).waitFor()
      const [saved] = await page.evaluate(() => JSON.parse(localStorage.getItem('thinkly.history')))
      console.log('Transcript:\n' + saved.lines.map((line) => '  ' + line.text).join('\n'))
    }
    await call.close()
  })
  return results
}

const names = process.argv.slice(2)
const unknown = names.find((name) => !Object.hasOwn(calls, name))
assert(!unknown, `Unknown call "${unknown}". Choose from ${Object.keys(calls).join(', ')}.`)

const thinkly = await startServer()
try {
  await waitForChatGPT(thinkly)
  const results = []
  for (const name of names.length ? names : Object.keys(calls))
    results.push(...(await hold(name, thinkly.url)))
  const passed = results.filter((r) => !r.problem).length
  const slowest = Math.max(0, ...results.map((r) => r.done ?? 0))
  console.log(`\n${passed}/${results.length} turns passed. Slowest answer: ${seconds(slowest)}.`)
  if (passed < results.length) process.exitCode = 1
} finally {
  thinkly.server.kill()
  await thinkly.stopped
}
