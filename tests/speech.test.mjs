import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acceptsAudioTrack, transcribe } from '../src/speech.ts'

const desktop = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36'

function setup(t, ua = desktop) {
  const transcript = [],
    interim = [],
    errors = [],
    issues = [],
    sound = { on: false },
    engines = []
  class Recognition {
    constructor() {
      engines.push(this)
    }
    start(...args) {
      this.args = args
      this.started = performance.now()
    }
    abort() {
      this.aborted = true
      this.onend()
    }
  }
  globalThis.window = { webkitSpeechRecognition: Recognition, setTimeout, clearTimeout }
  t.mock.getter(navigator, 'userAgent', () => ua)
  t.after(() => {
    delete globalThis.window
  })
  const track = { readyState: 'live', kind: 'audio' }
  const start = (shared = true) =>
    transcribe(track, {
      language: 'en-GB',
      shared,
      onInterim: (t) => interim.push(t),
      onFinal: (t) => transcript.push(t),
      onError: (e) => errors.push(e),
      onIssue: (m) => issues.push(m),
      speaking: () => sound.on,
    })
  return { transcript, interim, errors, issues, sound, engines, track, start, Recognition }
}

// Timers and performance.now share one clock. Hidden pages round timers up to a second.
function fakeClock(t, hidden = false) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.mock.method(performance, 'now', () => Date.now())
  const align = (ms) => (hidden ? Math.ceil((Date.now() + ms) / 1000) * 1000 - Date.now() : ms)
  window.setTimeout = (run, ms) => setTimeout(run, align(ms))
  window.clearTimeout = clearTimeout
  if (hidden) globalThis.document = { hidden }
  t.after(() => delete globalThis.document)
  return async (ms, step = () => {}) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      t.mock.timers.tick(10)
      step()
      await Promise.resolve()
    }
  }
}

function result(transcript, isFinal) {
  return Object.assign([{ transcript }], { isFinal })
}

test('a shared tab never silently uses a microphone on browsers that ignore start(track)', (t) => {
  assert.equal(acceptsAudioTrack(desktop), true)
  assert.equal(acceptsAudioTrack('Android Chrome/155.1'), false)
  assert.equal(acceptsAudioTrack('Safari/537.36'), false)
  const { start, engines } = setup(t, 'Chrome/134.0.0.0')
  assert.throws(() => start(), /desktop Chrome/)
  assert.equal(engines.length, 0)
  const stop = start(false)
  assert.deepEqual(engines[0].args, [])
  stop()
})

test('selected audio, interim text, cumulative final results and stop', (t) => {
  const { start, engines, track, transcript, interim } = setup(t)
  const stop = start()
  const [engine] = engines
  assert.equal(engine.args[0], track)
  assert.equal(engine.lang, 'en-GB')
  assert.equal(engine.continuous, true)
  const first = result('What is a tree?', true)
  engine.onresult({ resultIndex: 0, results: [first, result('Can', false)] })
  assert.deepEqual(interim, ['Can'])
  engine.onresult({ resultIndex: 0, results: [first, result('Can you give an example?', true)] })
  stop()
  engine.onresult({ resultIndex: 2, results: [first, first, result('stale', true)] })
  assert.deepEqual(transcript, ['What is a tree?', 'Can you give an example?'])
  assert.equal(engine.aborted, true)
})

test('pausing cancels scheduled recognition restarts', (t) => {
  const { start, engines } = setup(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  window.setTimeout = setTimeout
  window.clearTimeout = clearTimeout
  const stop = start()
  engines[0].onerror({ error: 'no-speech' })
  engines[0].onend()
  t.mock.timers.tick(110)
  assert.equal(engines.length, 2)
  engines[1].onend()
  stop()
  t.mock.timers.tick(110)
  assert.equal(engines.length, 2)
})

test('stable interim text on a silent track becomes one final question', (t) => {
  const { start, engines, transcript } = setup(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  window.setTimeout = setTimeout
  window.clearTimeout = clearTimeout
  const stop = start()
  const question = 'What would you improve'
  engines[0].onresult({ results: [result(question, false)] })
  t.mock.timers.tick(500)
  engines[0].onresult({ results: [result(question, false), result('first', false)] })
  t.mock.timers.tick(1000)
  assert.equal(transcript.length, 0)
  t.mock.timers.tick(600)
  t.mock.timers.tick(60)
  engines[0].onresult({ results: [result(question + ' first?', true)] })
  assert.deepEqual(transcript, [question + ' first'])
  assert.equal(engines.length, 2)
  stop()
})

test('uses installed language model and ignores late availability after stop', async (t) => {
  const { start, engines, Recognition } = setup(t)
  Recognition.available = async () => 'available'
  const cancel = start()
  cancel()
  const stop = start()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(engines.length, 1)
  assert.equal(engines[0].processLocally, true)
  stop()
})

test('one cumulative result can contain a split prompt and a separate follow-up', (t) => {
  const { start, engines, transcript, interim } = setup(t)
  const stop = start()
  const [engine] = engines
  const chunks = ['Can you', 'explain why', 'you chose this particular approach to the project?']
  const results = chunks.map((text) => result(text, true))
  engine.onresult({ results: [...results, result('How', false), result('so?', false)] })
  assert.deepEqual(transcript, [chunks.join(' ')])
  assert.equal(interim.at(-1), 'How so?')
  engine.onresult({ results: [...results, result('How so?', true)] })
  assert.deepEqual(transcript, [chunks.join(' '), 'How so?'])
  assert.equal(interim.at(-1), '')
  stop()
})

test('a missing alternative and repeated results do not lose the next Thai prompt', (t) => {
  const { start, engines, transcript } = setup(t)
  const stop = start()
  const results = [
    Object.assign([], { isFinal: true }),
    result('ช่วยเล่าเกี่ยวกับ', true),
    result('งานล่าสุดของคุณหน่อยครับ', true),
  ]
  engines[0].onresult({ results })
  engines[0].onresult({ results })
  assert.deepEqual(transcript, ['ช่วยเล่าเกี่ยวกับงานล่าสุดของคุณหน่อยครับ'])
  stop()
})

test('a permission error neither publishes the interim text nor reopens the input', (t) => {
  const { start, engines, transcript, interim, errors } = setup(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  window.setTimeout = setTimeout
  window.clearTimeout = clearTimeout
  const stop = start()
  const [engine] = engines
  engine.onresult({ results: [result('How did you', false)] })
  engine.onerror({ error: 'not-allowed' })
  engine.onend()
  engine.onresult({ results: [result('How did you improve it?', true)] })
  t.mock.timers.tick(2000)
  assert.equal(engines.length, 1)
  assert.deepEqual(transcript, [])
  assert.equal(interim.at(-1), '')
  assert.equal(errors.length, 1)
  assert.match(errors[0], /permissions/)
  stop()
})

test('recognition survives a ten second outage and hears the next question', async (t) => {
  const { start, engines, transcript, errors, issues } = setup(t)
  const wait = fakeClock(t)
  const stop = start()
  engines[0].onresult({ results: [result('How do you', false)] })
  await wait(200)
  let failed
  await wait(10_000, () => {
    if (failed === engines.at(-1)) return
    failed = engines.at(-1)
    failed.onerror({ error: 'network' })
    failed.onend()
  })
  assert.deepEqual(transcript, ['How do you'])
  assert.deepEqual(issues, ['Speech recognition lost its connection. Reconnecting…'])
  assert.ok(engines.length > 4 && engines.length < 12, `${engines.length} attempts`)
  await wait(4100)
  assert.notEqual(engines.at(-1), failed)
  engines.at(-1).onresult({ results: [result('What is a queue?', true)] })
  assert.deepEqual(transcript, ['How do you', 'What is a queue?'])
  assert.equal(issues.at(-1), '')
  assert.deepEqual(errors, [])
  stop()
})

test('the connection warning clears without speech, and separate short drops never show it', async (t) => {
  const { start, engines, errors, issues } = setup(t)
  const wait = fakeClock(t)
  const stop = start()
  for (let i = 0; i < 6; i++) {
    engines.at(-1).onerror({ error: 'network' })
    await wait(60_000)
  }
  assert.deepEqual(issues, [])
  for (let i = 0; i < 4; i++) {
    engines.at(-1).onerror({ error: 'network' })
    await wait(1600)
  }
  assert.equal(issues.length, 1)
  await wait(10_000)
  assert.deepEqual(issues.slice(1), [''])
  assert.deepEqual(errors, [])
  stop()
})

test('silence and session limits keep recognition running through a long call', async (t) => {
  const { start, engines, transcript, errors, issues } = setup(t)
  const wait = fakeClock(t)
  const stop = start()
  for (let i = 0; i < 100; i++) {
    await wait(8000)
    engines.at(-1).onerror({ error: 'no-speech' })
    engines.at(-1).onend()
    await wait(100)
  }
  for (let i = 0; i < 10; i++) {
    await wait(60_000)
    engines.at(-1).onresult({ results: [result('Question ' + i, false)] })
    engines.at(-1).onend()
    await wait(100)
  }
  assert.equal(engines.length, 111)
  assert.equal(transcript.length, 10)
  assert.deepEqual([...errors, ...issues], [])
  stop()
})

test('a service that ends at once is retried slowly instead of ending the session', async (t) => {
  const { start, engines, transcript, errors, issues } = setup(t)
  const wait = fakeClock(t)
  const stop = start()
  let ended
  await wait(20_000, () => {
    if (ended !== engines.at(-1)) (ended = engines.at(-1)).onend()
  })
  assert.ok(engines.length < 16, `${engines.length} attempts`)
  assert.equal(issues.length, 1)
  await wait(4100)
  engines.at(-1).onresult({ results: [result('What is a stack?', true)] })
  assert.deepEqual(transcript, ['What is a stack?'])
  assert.deepEqual(errors, [])
  engines.at(-1).onerror({ error: 'network' })
  const attempts = engines.length
  stop()
  await wait(5000)
  assert.equal(engines.length, attempts)
})

test('blank results keep the words already on screen', async (t) => {
  const { start, engines, transcript, interim } = setup(t)
  const wait = fakeClock(t)
  const stop = start()
  const [engine] = engines
  engine.onresult({ results: [result('What would you', false), result('improve first', false)] })
  engine.onresult({ results: [result('', true)] })
  assert.deepEqual(transcript, ['What would you improve first'])
  assert.equal(interim.at(-1), '')

  engine.onresult({ results: [result('', true), result('Tell me about a hard bug', false)] })
  engine.onresult({ results: [result('', true), result(' ', true), result('And', false)] })
  assert.deepEqual(transcript.slice(1), ['Tell me about a hard bug'])
  assert.equal(interim.at(-1), 'And')

  // The interim result disappears without a final one.
  engine.onresult({ results: [result('', true), result('', true)] })
  assert.equal(interim.at(-1), 'And')
  await wait(1600)
  assert.deepEqual(transcript.slice(2), ['And'])
  assert.equal(interim.at(-1), '')
  stop()
})

test('stalled results do not cut off a speaker, and the next recognizer hears the next question', async (t) => {
  const { start, engines, transcript, sound } = setup(t)
  const wait = fakeClock(t)
  const stop = start()
  const question = 'How would you migrate a large database without downtime'
  sound.on = true
  engines[0].onresult({ results: [result('How would you migrate a large', false)] })
  await wait(2500)
  assert.deepEqual(transcript, [])
  engines[0].onresult({ results: [result(question, false)] })
  sound.on = false
  await wait(1600)
  assert.deepEqual(transcript, [question])
  engines[1].onresult({ results: [result('What is a stack?', true)] })
  assert.deepEqual(transcript, [question, 'What is a stack?'])

  // Constant background noise must not hold a phrase back for long.
  sound.on = true
  engines[1].onresult({ results: [result('', true), result('What is a queue', false)] })
  await wait(3800)
  assert.equal(transcript.at(-1), 'What is a queue')
  stop()
})

test('a hidden page misses nothing between recognizers but does not retry in a tight loop', async (t) => {
  const { start, engines, transcript } = setup(t)
  const wait = fakeClock(t, true)
  const stop = start()
  await wait(8000)
  engines[0].onerror({ error: 'no-speech' })
  engines[0].onend()
  await Promise.resolve()
  assert.equal(engines.length, 2)
  assert.equal(engines[1].started, Date.now())

  engines[1].onresult({ results: [result('What is a queue', false)] })
  let gap
  await wait(4000, () => {
    if (engines[1].aborted) gap ??= Date.now()
  })
  assert.deepEqual(transcript, ['What is a queue'])
  assert.equal(engines.length, 3)
  assert.equal(engines[2].started, gap)

  engines[2].onerror({ error: 'network' })
  await Promise.resolve()
  assert.equal(engines.length, 4)
  let ended
  await wait(5000, () => {
    if (ended !== engines.at(-1)) (ended = engines.at(-1)).onend()
  })
  assert.ok(engines.length <= 9, `${engines.length} attempts`)
  stop()
})

test('a sentence that Chrome drops without finishing is kept', async (t) => {
  const { start, engines, transcript, sound } = setup(t)
  const wait = fakeClock(t)
  const stop = start()
  const say = (...parts) => engines.at(-1).onresult({ results: parts.map((part) => result(part, false)) })
  // Recorded from a real call. After a pause the results begin again with the
  // next sentence, and the first one never becomes final.
  sound.on = true
  say("let's say you have two", 'deadlines on the same')
  await wait(200)
  say("let's say you have two deadlines on the same", 'day')
  await wait(1430)
  say('how')
  assert.deepEqual(transcript, ["let's say you have two deadlines on the same day"])
  await wait(120)
  say('how would')
  await wait(900)
  say('how would you prioritize', 'them')
  engines.at(-1).onresult({ results: [result('how would you prioritize them', true)] })
  assert.deepEqual(transcript, [
    "let's say you have two deadlines on the same day",
    'how would you prioritize them',
  ])
  stop()
})

test('an unrelated final keeps the sentence it replaced, but corrections do not repeat it', async (t) => {
  const { start, engines, transcript } = setup(t)
  const wait = fakeClock(t)
  const stop = start()
  const send = (text, final) => engines.at(-1).onresult({ results: [result(text, final)] })
  send('we have about twelve people in austin', false)
  await wait(900)
  send('what is your biggest weakness', true)
  assert.deepEqual(transcript, ['we have about twelve people in austin', 'what is your biggest weakness'])
  stop()

  const again = setup(t)
  const end = again.start()
  const revise = (text, final) => again.engines.at(-1).onresult({ results: [result(text, final)] })
  revise('lead say you have to deadlines', false)
  await wait(200)
  revise("let's say you have", false)
  await wait(900)
  revise("let's say you have two deadlines", true)
  assert.deepEqual(again.transcript, ["let's say you have two deadlines"])
  end()
})
