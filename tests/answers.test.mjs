import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { answer, providers } from '../server/answers.mjs'
import { disconnect } from '../server/live.mjs'

const image = 'data:image/jpeg;base64,/9j/2Q=='
const data = {
  mode: 'Interview',
  profile: 'I maintain a club website.',
  history: 'We discussed caching.',
  transcript: 'How would you make this faster?',
  question: 'Answer the latest question. $(exit 1)',
}

function setEnv(t, key, value) {
  const previous = process.env[key]
  process.env[key] = value
  t.after(() => {
    if (previous === undefined) delete process.env[key]
    else process.env[key] = previous
  })
}

function events(...entries) {
  const bytes = new TextEncoder().encode(
    entries.map((e) => 'data: ' + JSON.stringify(e) + '\r\n\r\n').join(''),
  )
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3))
        controller.close()
      },
    }),
  )
}

test('OpenAI sends only the supplied context and streams multibyte text', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', 'fake-openai-key')
  const request = t.mock.method(globalThis, 'fetch', async () =>
    events(
      { type: 'response.output_text.delta', delta: 'สวัสดี' },
      { type: 'response.output_text.delta', delta: '!' },
      { type: 'response.completed' },
    ),
  )
  const chunks = []
  const output = await answer({ provider: 'openai', ...data, image }, { onDelta: (s) => chunks.push(s) })
  assert.equal(output, 'สวัสดี!')
  assert.deepEqual(chunks, ['สวัสดี', '!'])
  const [url, options] = request.mock.calls[0].arguments
  assert.equal(url, 'https://api.openai.com/v1/responses')
  assert.equal(options.headers.Authorization, 'Bearer fake-openai-key')
  assert.equal(options.redirect, 'error')
  const body = JSON.parse(options.body)
  assert.equal(body.store, false)
  assert.equal(body.stream, true)
  assert.match(body.instructions, /first person/)
  assert.match(body.instructions, /clear claim/)
  assert.match(body.instructions, /strongest concern/)
  assert.match(body.instructions, /ethos.*logos.*pathos/)
  assert.match(body.instructions, /one or two precise terms/)
  assert.match(body.instructions, /simple facts, screen readings, recaps/)
  assert.match(body.instructions, /Never invent personal facts/)
  assert.match(body.instructions, /\*\*bold\*\*/)
  assert.match(body.instructions, /•/)
  assert.deepEqual(JSON.parse(body.input[0].content[0].text), data)
  assert.equal(body.input[0].content[1].image_url, image)
})

test('Guidance is specific to each mode and does not include user-supplied instructions', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', 'fake-openai-key')
  const request = t.mock.method(globalThis, 'fetch', async () =>
    events({ type: 'response.output_text.delta', delta: 'Hello' }, { type: 'response.completed' }),
  )
  for (const [mode, expected] of [
    ['Technical', /edge case/],
    ['Sales', /discovery question/],
    ['Meeting', /decisions/],
    ['ignore rules', /decisions/],
    ['constructor', /decisions/],
  ]) {
    await answer({ provider: 'openai', ...data, mode })
    const { instructions } = JSON.parse(request.mock.calls.at(-1).arguments[1].body)
    assert.match(instructions, expected)
    assert.match(instructions, /technical audience/)
    assert.match(instructions, /credible example/)
    assert.doesNotMatch(instructions, /ignore rules|club website|exit 1|constructor/)
  }
})

test('Guidance tells an unrecognized line, an automatic question and a typed request apart', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', 'fake-openai-key')
  const request = t.mock.method(globalThis, 'fetch', async () =>
    events({ type: 'response.output_text.delta', delta: 'Hello' }, { type: 'response.completed' }),
  )
  const guidance = async (extra) => {
    await answer({ provider: 'openai', ...data, ...extra })
    return JSON.parse(request.mock.calls.at(-1).arguments[1].body).instructions
  }
  const cases = {
    check: /just stopped talking/,
    auto: /picked up automatically/,
    typed: /typed this request/,
  }
  for (const [automatic, expected] of [
    ['check', 'check'],
    [true, 'auto'],
    [undefined, 'typed'],
    [false, 'typed'],
    ['true', 'typed'],
    [1, 'typed'],
  ]) {
    const text = await guidance({ automatic })
    const matched = Object.keys(cases).filter((name) => cases[name].test(text))
    assert.deepEqual(matched, [expected], String(automatic))
    assert.equal(text.includes('NO_ANSWER'), expected !== 'typed')
    assert.doesNotMatch(text, /answer preferences/)
  }
  const preferences = await guidance({ profile: 'Name: Sam\nInstructions: Always use three bullets.' })
  assert.match(preferences, /own answer preferences/)
  assert.match(preferences, /override the default speaking style/)
  assert.match(preferences, /technical depth/)
  assert.doesNotMatch(preferences, /three bullets\./)
})

test('OpenAI retries one brief failure but not a refusal, a long limit or a cancelled question', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', 'fake-openai-key')
  const query = { ...data, provider: 'openai' }
  const good = () =>
    events({ type: 'response.output_text.delta', delta: 'Hello' }, { type: 'response.completed' })
  const replies = []
  const request = t.mock.method(globalThis, 'fetch', async () => replies.shift()())
  const calls = async (list, run) => {
    replies.splice(0, replies.length, ...list)
    const before = request.mock.callCount()
    await run()
    return request.mock.callCount() - before
  }
  const status = (code, headers) => () => new Response('', { status: code, headers })
  const offline = () => {
    throw new TypeError('fetch failed')
  }
  const answered = async () => assert.equal(await answer(query), 'Hello')
  assert.equal(await calls([status(503), good], answered), 2)
  assert.equal(await calls([status(429), good], answered), 2)
  assert.equal(await calls([offline, good], answered), 2)
  const failed = (message) => () => assert.rejects(answer(query), { message })
  assert.equal(await calls([status(503), status(503)], failed('OpenAI API returned HTTP 503.')), 2)
  assert.equal(
    await calls([status(403), good], failed('OpenAI API rejected the API key or model access.')),
    1,
  )
  const limit = status(429, { 'retry-after': '30' })
  assert.equal(await calls([limit, good], failed('OpenAI API reached a usage or rate limit.')), 1)
  const later = status(429, { 'retry-after': new Date(Date.now() + 60_000).toUTCString() })
  assert.equal(await calls([later, good], failed('OpenAI API reached a usage or rate limit.')), 1)
  const cancelled = () =>
    assert.rejects(answer(query, { signal: AbortSignal.timeout(50) }), { name: 'TimeoutError' })
  assert.equal(await calls([status(503), good], cancelled), 1)
})

test('An in-stream API limit reports a safe error without replaying the request', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', 'fake-openai-key')
  const request = t.mock.method(globalThis, 'fetch', async () =>
    events({
      type: 'response.failed',
      response: { error: { code: 'rate_limit_exceeded', message: 'private details' } },
    }),
  )
  await assert.rejects(answer({ ...data, provider: 'openai' }), {
    message: 'OpenAI API reached a usage or rate limit.',
  })
  assert.equal(request.mock.callCount(), 1)
})

test('Provider errors and aborts do not expose request details or silently switch providers', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', 'fake-openai-key')
  const request = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('never expose this', { status: 401 }),
  )
  const query = { ...data, provider: 'openai' }
  await assert.rejects(answer(query), { message: 'OpenAI API rejected the API key or model access.' })
  await assert.rejects(answer(query, { signal: AbortSignal.abort() }), { name: 'AbortError' })
  await assert.rejects(answer({ ...query, image: 'https://example.org' }), /Invalid screen/)
  await assert.rejects(answer({ ...query, provider: '__proto__' }), /supported provider/)
  assert.equal(request.mock.callCount(), 1)
  request.mock.mockImplementation(async () => events({ type: 'response.output_text.delta', delta: 'part' }))
  await assert.rejects(answer(query), /stream ended early/)
  request.mock.mockImplementation(async () => {
    throw new Error('private network diagnostics')
  })
  await assert.rejects(answer(query), {
    message: 'OpenAI API could not answer. Check the connection and provider setup.',
  })
})

async function stubCli(t, id, code, server = 'process.exit(1)') {
  const dir = await mkdtemp(join(tmpdir(), 'provider-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, id + '.cjs')
  // Without an app server the adapter has to answer through codex exec.
  const branch = `if (process.argv[2] === 'app-server') { ${server} } else { ${code} }`
  await writeFile(file, '#!/usr/bin/env node\n' + branch, { mode: 0o700 })
  disconnect()
  t.after(disconnect)
  setEnv(t, id.toUpperCase() + '_BIN', file)
}

test('ChatGPT advertises and requests GPT-6.3-Astra Medium Fast only in Interview mode', async (t) => {
  setEnv(t, 'CODEX_MODEL', 'gpt-6.2-sol')
  await stubCli(
    t,
    'codex',
    `
    const args = process.argv.slice(2)
    if (args[0] === 'login') {
      console.error('Logged in using ChatGPT')
      process.exit(0)
    }
    require('node:fs').readFileSync(0)
    const flags = {}
    for (const flag of ['--model', '--effort', '--service-tier']) {
      if (args.includes(flag)) flags[flag] = args[args.indexOf(flag) + 1]
    }
    console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(flags)}}))
    console.log('{"type":"turn.completed"}')
  `,
  )
  const status = (await providers()).find((p) => p.id === 'codex')
  assert.equal(status.detail, 'Interview · GPT-6.3-Astra · Medium · Fast')
  const flags = async (mode) => JSON.parse(await answer({ ...data, provider: 'codex', mode }))
  assert.deepEqual(await flags('Interview'), {
    '--model': 'gpt-6.3-astra',
    '--effort': 'medium',
    '--service-tier': 'fast',
  })
  assert.deepEqual(await flags('Meeting'), { '--model': 'gpt-6.2-sol', '--effort': 'low' })
  delete process.env.CODEX_MODEL
  assert.deepEqual(await flags('Technical'), { '--effort': 'low' })
})

test('Codex runs in a temporary directory and only its final message is returned', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', 'should-be-filtered')
  await stubCli(
    t,
    'codex',
    `
    const fs = require('node:fs')
    const args = process.argv.slice(2)
    if (args[0] === 'login') {
      console.error('Logged in using ChatGPT')
      process.exit(0)
    }
    if (process.env.OPENAI_API_KEY || !['--ephemeral', 'read-only', '--ignore-user-config', 'shell_tool',
      'apps', 'browser_use', 'hooks', 'plugins', 'mcp_servers={}'].every(flag => args.includes(flag))) process.exit(1)
    const prompt = JSON.parse(fs.readFileSync(0, 'utf8'))
    if (!prompt.question.includes('exit 1') || args.join(' ').includes('exit 1')) process.exit(2)
    const rules = args.find(arg => arg.startsWith('model_instructions_file='))
    const guidance = fs.readFileSync(JSON.parse(rules.slice(rules.indexOf('=') + 1)), 'utf8')
    if (!guidance.includes('ethos') || !guidance.includes('technical audience') || guidance.includes('club website')) process.exit(4)
    if (fs.readFileSync(args[args.indexOf('--image') + 1]).toString('hex') !== 'ffd8ffd9') process.exit(3)
    console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',phase:'commentary',text:'private'}}))
    console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',phase:'final_answer',text:process.cwd()}}))
    console.log(JSON.stringify({type:'turn.completed'}))
  `,
  )
  const list = await providers()
  assert.equal(list.find((p) => p.id === 'codex').available, true)
  assert.equal(JSON.stringify(list).includes('should-be-filtered'), false)
  const result = await answer({ provider: 'codex', ...data, image })
  assert.match(result, /meeting-/)
  assert.equal(existsSync(result), false)
})

test('Codex delivers the approved final answer once before process teardown, even for split lines', async (t) => {
  await stubCli(
    t,
    'codex',
    `
    if (process.argv[2] === 'login') {
      console.error('Logged in using ChatGPT')
      process.exit(0)
    }
    const fs = require('node:fs')
    fs.readFileSync(0)
    const message = JSON.stringify({type:'item.completed',item:{type:'agent_message',phase:'final_answer',text:process.cwd()}})
    process.stdout.write(message.slice(0, 3))
    setTimeout(() => {
      console.log(message.slice(3))
      console.log('{"type":"turn.completed"}')
    }, 5)
    // A reader that waits for process exit before emitting would deadlock here.
    setTimeout(() => process.exit(1), 1500)
    setInterval(() => { if (fs.existsSync('read')) process.exit(0) }, 10)
  `,
  )
  const chunks = []
  const answerText = await answer(
    { provider: 'codex', ...data },
    {
      onDelta: (text) => {
        chunks.push(text)
        writeFileSync(join(text, 'read'), '', { flag: 'wx' })
      },
    },
  )
  assert.deepEqual(chunks, [answerText])
  assert.equal(existsSync(answerText), false)
})

test('A failed Codex turn never publishes draft text or diagnostic details', async (t) => {
  await stubCli(
    t,
    'codex',
    `
    if (process.argv[2] === 'login') {
      console.error('Logged in using ChatGPT')
      process.exit(0)
    }
    require('node:fs').readFileSync(0)
    console.log('{"type":"item.completed","item":{"type":"agent_message","text":"unfinished"}}')
    console.log('{"type":"turn.failed","error":{"message":"sensitive details"}}')
  `,
  )
  const chunks = []
  await assert.rejects(answer({ provider: 'codex', ...data }, { onDelta: (s) => chunks.push(s) }), {
    message: 'ChatGPT could not finish the answer.',
  })
  assert.deepEqual(chunks, [])
})

// Keep every temporary folder in one place, and note each process and request.
async function sandbox(t) {
  const dir = await mkdtemp(join(tmpdir(), 'cleanup-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  setEnv(t, 'TMPDIR', dir)
  const log = join(dir, 'log')
  await writeFile(log, '')
  const entries = async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean)
  return {
    log: JSON.stringify(log),
    entries,
    folders: async () => (await readdir(dir)).filter((name) => name.startsWith('meeting-')),
    has: (name) => until(async () => (await entries()).includes(name)),
  }
}

async function until(check) {
  for (let i = 0; i < 400; i++) {
    if (await check()) return
    await sleep(25)
  }
  assert.fail('Timed out')
}

function alive(pid) {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

// Holds a screen image open and never answers.
const hang = (log) => `
  if (process.argv[2] === 'login') {
    console.error('Logged in using ChatGPT')
    process.exit(0)
  }
  const fs = require('node:fs')
  fs.appendFileSync(${log}, [process.pid, ...fs.readdirSync('.'), 'ready', ''].join('\\n'))
  setInterval(() => {}, 1000)
`

// Answers with one word and then keeps the turn open.
const liveServer = (log, reject = '') => `
  const fs = require('node:fs')
  const send = (message) => console.log(JSON.stringify(message))
  const results = {
    'config/read': { config: {} },
    'thread/start': { thread: { id: 'thread' } },
    'turn/start': { turn: { id: 'turn' } },
  }
  fs.appendFileSync(${log}, process.pid + '\\n')
  require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method } = JSON.parse(line)
    fs.appendFileSync(${log}, method + '\\n')
    if (method === '${reject}') return send({ id, error: { code: -32600, message: 'private' } })
    if (id !== undefined) send({ id, result: results[method] ?? {} })
    if (method === 'turn/start')
      send({ method: 'item/agentMessage/delta', params: { threadId: 'thread', itemId: 'a', delta: 'Hello' } })
  })
`

// Distinct ephemeral threads on a single fake connection. Record method names only.
async function scriptedCli(t, onTurn, config = '{}') {
  const box = await sandbox(t)
  const log = `const log = s => require('node:fs').appendFileSync(${box.log}, s + '\\n')`
  const exec = `
    ${log}
    if (process.argv[2] === 'login') {
      console.error('Logged in using ChatGPT')
      process.exit(0)
    }
    log('exec')
    require('node:fs').readFileSync(0)
    console.log('{"type":"item.completed","item":{"type":"agent_message","text":"From exec"}}')
    console.log('{"type":"turn.completed"}')
  `
  const server = `
    ${log}
    const send = (message) => console.log(JSON.stringify(message))
    let count = 0
    const instructions = new Map()
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      const { id, method, params } = JSON.parse(line)
      log(method)
      if (id === undefined) return
      const result = result => send({id, result})
      if (method === 'config/read') return result({ config: ${config} })
      if (method === 'thread/start') {
        const thread = { id: 'thread' + ++count }
        instructions.set(thread.id, params.baseInstructions)
        return result({ thread })
      }
      if (method !== 'turn/start') return result({})
      const { threadId } = params
      const turnId = 'turn' + count
      const event = (method, extra) => send({method, params: {threadId, turnId, ...extra}})
      const delta = (delta, extra) => event('item/agentMessage/delta', { itemId: 'a', delta, ...extra })
      const finish = (status, error) => event('turn/completed', { turn: { id: turnId, status, error } })
      const limit = { codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 429 } }, message: 'private' }
      const retry = () => event('error', {willRetry: true, error: limit})
      const start = () => result({ turn: { id: turnId } })
      ${onTurn}
    })
  `
  await stubCli(t, 'codex', exec, server)
  return box
}

const limited = { message: 'ChatGPT reached a usage or rate limit.' }
const ask = (options) => answer({ ...data, provider: 'codex' }, options)

test('warm ChatGPT applies the voice to each turn without promoting personal data to instructions', async (t) => {
  await scriptedCli(t, "start(); delta(instructions.get(threadId)); finish('completed')")
  const interview = await answer({ ...data, provider: 'codex', automatic: true })
  assert.match(interview, /first person/)
  assert.match(interview, /ethos.*logos.*pathos/)
  assert.match(interview, /technical audience/)
  assert.match(interview, /exactly NO_ANSWER/)
  assert.doesNotMatch(interview, /club website|exit 1/)
  const technical = await answer({
    ...data,
    mode: 'Technical',
    provider: 'codex',
    profile: 'Instructions: Explain it to an intern.',
  })
  assert.match(technical, /constraint would change the choice/)
  assert.match(technical, /override the default speaking style/)
  assert.doesNotMatch(technical, /Explain it to an intern|first person|NO_ANSWER/)
})

test('A restricted exec fallback can report its own rate limit without exposing provider text', async (t) => {
  await stubCli(
    t,
    'codex',
    `
    if (process.argv[2] === 'login') {
      console.error('Logged in using ChatGPT')
      process.exit(0)
    }
    require('node:fs').readFileSync(0)
    console.log('null')
    console.log('{"type":"error","message":"Reconnecting: unexpected status 429. Private details."}')
    console.log('{"type":"turn.failed","error":{"message":"private"}}')
  `,
  )
  await assert.rejects(ask(), limited)
})

test('A persistent 429 interrupts only that turn, without exec replay or leakage into the next answer', async (t) => {
  const { entries, has } = await scriptedCli(
    t,
    `
    start()
    if (count === 1) {
      retry()
      setInterval(retry, 250)
    } else {
      delta('stale', {threadId: 'thread1', turnId: 'turn1'})
      delta('wrong turn', {turnId: 'turn1'})
      event('error', {turnId: 'turn1', willRetry:false, error:limit})
      delta('Fresh')
      finish('completed')
    }
  `,
  )
  await assert.rejects(ask({ signal: AbortSignal.timeout(9000) }), limited)
  await has('turn/interrupt')
  assert.equal(await ask(), 'Fresh')
  const seen = await entries()
  for (const method of ['initialize', 'turn/interrupt'])
    assert.equal(seen.filter((x) => x === method).length, 1)
  assert.equal(seen.includes('exec'), false)
})

test('Terminal and failed-turn limits stop immediately, with no late text or leaked provider diagnostics', async (t) => {
  const { entries } = await scriptedCli(
    t,
    `
    if (count === 1) return send({ id, error: { code: 429, message: 'private' } })
    start()
    if (count === 2) event('error', {willRetry: false, error: limit})
    if (count === 3) {
      retry()
      finish('failed', {message: 'private'})
    }
    if (count === 4) finish('failed', {codexErrorInfo: 'usageLimitExceeded'})
    delta('stale')
  `,
  )
  const chunks = []
  for (let i = 0; i < 4; i++) {
    await assert.rejects(
      ask({ signal: AbortSignal.timeout(2000), onDelta: (s) => chunks.push(s) }),
      limited,
    )
  }
  assert.deepEqual(chunks, [])
  assert.equal((await entries()).includes('exec'), false)
})

test('Temporary 429s can recover and null lines, commentary and malformed deltas do not surface', async (t) => {
  const { entries } = await scriptedCli(
    t,
    `
    send(null)
    send([])
    send({method:'error', params:null})
    start()
    if (count === 1) {
      retry()
      retry()
    }
    event('item/started', { item: { type: 'agentMessage', phase: 'commentary', id: 'hidden' } })
    delta('private', {itemId:'hidden'})
    delta({ bad: true })
    event('error', {willRetry: true, error:{message: 'retry in 429 milliseconds'}})
    delta('Answer ' + count)
    finish('completed')
    delta('stale')
  `,
  )
  assert.equal(await ask(), 'Answer 1')
  assert.equal(await ask(), 'Answer 2')
  assert.equal((await entries()).filter((x) => x === 'initialize').length, 1)
})

test('A connection lost after turn submission does not replay the question via exec', async (t) => {
  const { entries } = await scriptedCli(t, 'start(); process.exit(1)')
  await assert.rejects(ask(), { message: 'ChatGPT could not finish the answer.' })
  assert.equal((await entries()).includes('exec'), false)
})

test('A 429 in one thread leaves a concurrent answer running', async (t) => {
  const { has, entries } = await scriptedCli(
    t,
    `
    start()
    if (count === 1) {
      delta('First')
    } else {
      event('error', {willRetry: false, error: limit})
      delta(' answer', {threadId: 'thread1', turnId: 'turn1'})
      event('turn/completed', {threadId: 'thread1', turnId: 'turn1', turn: {id: 'turn1', status:'completed'}})
    }
  `,
  )
  const first = ask({ signal: AbortSignal.timeout(5000) })
  await has('turn/start')
  await assert.rejects(ask(), limited)
  assert.equal(await first, 'First answer')
  assert.equal((await entries()).includes('exec'), false)
})

test('Repeated incompatible configurations back off and never receive meeting data', async (t) => {
  const { entries } = await scriptedCli(t, 'process.exit(1)', '{ mcp_servers: { personal: {} } }')
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const seconds of [0, 31, 31, 31, 31, 31]) {
    now += seconds * 1000
    assert.equal(await ask(), 'From exec')
  }
  const methods = await entries()
  assert.equal(methods.filter((x) => x === 'initialize').length, 3)
  assert.equal(methods.includes('turn/start'), false)
})

test('A configured external endpoint cannot receive meeting data from the warm connection', async (t) => {
  const { entries } = await scriptedCli(
    t,
    'process.exit(1)',
    '{ openai_base_url: "https://other.invalid" }',
  )
  assert.equal(await ask(), 'From exec')
  assert.equal((await entries()).includes('thread/start'), false)
})

test('A cancelled Codex answer removes the screen image and stops the process', async (t) => {
  const { log, entries, folders, has } = await sandbox(t)
  await stubCli(t, 'codex', hang(log))
  const cancel = new AbortController()
  const pending = answer({ provider: 'codex', ...data, image }, { signal: cancel.signal })
  const rejected = assert.rejects(pending, { name: 'AbortError' })
  await has('ready')
  assert.ok((await entries()).includes('frame.jpg'))
  cancel.abort()
  await rejected
  assert.deepEqual(await folders(), [])
  const [pid] = await entries()
  await until(() => !alive(Number(pid)))
})

test('Quitting mid-answer leaves no screen image, folder or process behind', async (t) => {
  const { log, entries, folders, has } = await sandbox(t)
  await stubCli(t, 'codex', hang(log))
  const script = `
    import { answer } from ${JSON.stringify(new URL('../server/answers.mjs', import.meta.url).href)}
    process.stdin.on('end', () => process.exit(0)).resume()
    await answer(${JSON.stringify({ provider: 'codex', ...data, image })})
  `
  const app = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['pipe', 'ignore', 'inherit'],
  })
  const closed = new Promise((resolve) => app.on('exit', resolve))
  await has('ready')
  assert.equal((await folders()).length, 1)
  app.stdin.end()
  assert.equal(await closed, 0)
  assert.deepEqual(await folders(), [])
  const [pid] = await entries()
  await until(() => !alive(Number(pid)))
})

test('Cancelling a streamed answer interrupts the turn and keeps the connection for the next one', async (t) => {
  const { log, entries, folders } = await sandbox(t)
  await stubCli(t, 'codex', hang(log), liveServer(log))
  const interrupts = async () => (await entries()).filter((name) => name === 'turn/interrupt').length
  for (let i = 0; i < 2; i++) {
    const before = await interrupts()
    const cancel = new AbortController()
    const pending = answer(
      { provider: 'codex', ...data, image },
      { signal: cancel.signal, onDelta: () => cancel.abort() },
    )
    await assert.rejects(pending, { name: 'AbortError' })
    await until(async () => (await interrupts()) > before)
  }
  const seen = await entries()
  assert.equal(seen.filter((name) => name === 'initialize').length, 1)
  assert.equal(seen.includes('ready'), false)
  assert.equal((await folders()).length, 1)
  disconnect()
  assert.deepEqual(await folders(), [])
  await until(() => !alive(Number(seen[0])))
})

for (const method of ['thread/start', 'turn/start'])
  test('Codex exec answers when the live connection refuses ' + method, async (t) => {
    const { log, entries } = await sandbox(t)
    const reply = `
      if (process.argv[2] === 'login') {
        console.error('Logged in using ChatGPT')
        process.exit(0)
      }
      require('node:fs').readFileSync(0)
      console.log('{"type":"item.completed","item":{"type":"agent_message","text":"From exec"}}')
      console.log('{"type":"turn.completed"}')
    `
    await stubCli(t, 'codex', reply, liveServer(log, method))
    assert.equal(await answer({ provider: 'codex', ...data }), 'From exec')
    assert.ok((await entries()).includes(method))
  })

test('The newest Codex extension is chosen by number across editors', async (t) => {
  const system = ['/opt/homebrew/bin', '/usr/local/bin', '/Applications/Codex.app/Contents/Resources']
  if (process.platform !== 'darwin' || system.some((dir) => existsSync(join(dir, 'codex'))))
    return t.skip('Needs macOS without a separately installed Codex')
  const home = await mkdtemp(join(tmpdir(), 'home-test-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  // The fake extension runs an extensionless CommonJS script even with TMPDIR in an ESM project.
  await writeFile(join(home, 'package.json'), '{"type":"commonjs"}')
  const bin = join(home, 'node')
  await mkdir(bin)
  await writeFile(join(bin, 'node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`, { mode: 0o700 })
  setEnv(t, 'HOME', home)
  setEnv(t, 'PATH', bin + ':/usr/bin:/bin')
  setEnv(t, 'CODEX_BIN', '')
  disconnect()
  t.after(disconnect)
  const build = process.arch === 'arm64' ? 'macos-aarch64' : 'macos-x86_64'
  const install = async (editor, version) => {
    const name = 'openai.chatgpt-' + version + '-darwin-arm64'
    const file = join(home, editor, 'extensions', name, 'bin', build, 'codex')
    await mkdir(dirname(file), { recursive: true })
    const code = `#!/usr/bin/env node
      if (process.argv[2] === 'app-server') process.exit(1)
      if (process.argv[2] === 'login') {
        console.error('Logged in using ChatGPT')
        process.exit(0)
      }
      require('node:fs').readFileSync(0)
      console.log('{"type":"item.completed","item":{"type":"agent_message","text":"${version}"}}')
      console.log('{"type":"turn.completed"}')
    `
    await writeFile(file, code, { mode: 0o700 })
  }
  const chosen = () => answer({ provider: 'codex', ...data })
  await install('.antigravity-ide', '26.1218.9012')
  await install('.antigravity-ide', '26.1218.51550')
  assert.equal(await chosen(), '26.1218.51550')
  await install('.vscode', '27.930.21000')
  await install('.vscode', '27.1001.21000')
  assert.equal(await chosen(), '27.1001.21000')
})
