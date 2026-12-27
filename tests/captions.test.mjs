import test from 'node:test'
import assert from 'node:assert/strict'
import { captionQuestion, monitor } from '../src/captions.ts'

test('read wrapped questions without names or Zoom controls', () => {
  assert.equal(
    captionQuestion(
      'Alex: Could you tell me about a time you had to explain something\ntechnical to someone with no prior experience?\nMute\nStart video\nChat\nShare\nParticipants (3)\nMore\nLeave',
    ),
    'Could you tell me about a time you had to explain something technical to someone with no prior experience?',
  )
})
test('screen controls are not interview questions', () => {
  assert.equal(
    captionQuestion('03:20\nChats\nMute\nView\nSecurity\nStart video\nShow captions\nShare screen'),
    null,
  )
})
test('a question wrapped over several rows is read as a whole', () => {
  const read = (...rows) => captionQuestion(rows.join('\n'))
  assert.equal(
    read(
      'Can you tell me about a time you had to explain',
      'something technical to someone with no prior',
      'experience?',
    ),
    'Can you tell me about a time you had to explain something technical to someone with no prior experience?',
  )
  assert.equal(
    read('That helps. What was the', 'biggest challenge you faced at your last job?'),
    'What was the biggest challenge you faced at your last job?',
  )
  assert.equal(
    read('How would you upgrade a cluster that runs', 'Kubernetes without any downtime?'),
    'How would you upgrade a cluster that runs Kubernetes without any downtime?',
  )
  assert.equal(
    read('Alex Kim', 'Quarterly revenue by region', 'Which database would you pick?'),
    'Which database would you pick?',
  )
  assert.equal(read('How do you approach', 'security'), 'How do you approach security?')
})
test('wrapped statements are not questions', () => {
  for (const rows of [
    'Last month the team\nhad some trouble with the new billing flow.',
    'I think the numbers we saw\ncan still be explained by the exports.',
    'had some trouble with the new billing flow. We fixed it.',
    'experience? Take your time.',
  ])
    assert.equal(captionQuestion(rows), null)
})
test('toolbar labels are not added to an unpunctuated question', () => {
  const bar = '\nAudio\nVideo\nParticipants 3\nChat\nReact\nShare\nAl Companion\nRaise hand\nMore'
  assert.equal(
    captionQuestion('How would you design a rate limiter' + bar),
    'How would you design a rate limiter?',
  )
  for (const rows of [
    'How do you manage state in\nReact',
    'How do you manage state in\nReact' + bar,
    'How do you manage state in\nReact?' + bar,
  ])
    assert.equal(captionQuestion(rows), 'How do you manage state in React?')
})
test('only a speaker name is removed before a colon', () => {
  for (const question of [
    'Can you explain this tradeoff: consistency versus availability?',
    'What is the difference between: a process and a thread?',
  ])
    assert.equal(captionQuestion(question), question)
  for (const who of [
    'Alex',
    'Alex Kim',
    'Will Smith',
    'Maria de la Cruz',
    'Dr. Kim',
    'Speaker 2',
    'Alex (Acme)',
  ])
    assert.equal(captionQuestion(who + ': What is a mutex?'), 'What is a mutex?')
})
test('the captions of the user are not the interviewer', () => {
  const mine = 'I would start with a queue. Do you want me to\nexplain how the queue would work?'
  for (const who of ['Zane', 'ZANE', 'You', 'Zane Miller (You)'])
    assert.equal(captionQuestion(who + ': ' + mine, 'Zane'), null)
  assert.equal(captionQuestion('Zane: ' + mine + '\nAlex: What is a mutex?', 'Zane'), 'What is a mutex?')
  assert.equal(captionQuestion('Alex: What is a mutex?\nZane: ' + mine, 'Zane'), 'What is a mutex?')
  assert.equal(captionQuestion('Zane Smith: What is a mutex?', 'Zane'), 'What is a mutex?')
  assert.equal(captionQuestion('Alex: What is a mutex?', ''), 'What is a mutex?')
})

/** Feed screen text to the monitor, one entry per read, and collect what it asks. */
async function watch(screens, { seen = new Set(), me = '' } = {}) {
  const asked = []
  const { window, fetch } = globalThis
  let n = 0
  globalThis.window = { setTimeout: (next) => setImmediate(next) }
  globalThis.fetch = async () => Response.json({ text: screens[n++] })
  try {
    await new Promise((resolve, reject) => {
      const stop = monitor(
        () => {
          if (n < screens.length) return 'data:image/jpeg;base64,/9j/'
          stop()
          resolve()
        },
        (q) => asked.push(q),
        () => reject(Error('Caption reading stopped.')),
        seen,
        me,
      )
    })
  } finally {
    globalThis.window = window
    globalThis.fetch = fetch
  }
  return asked
}
const hold = (screen, reads) => Array(reads).fill(screen)
test('wrapped questions retain a condition or a second clause after OCR capitalization', async () => {
  const initial = 'How would you do that?'
  const screen = 'Alex: And in production,\nHow would you do that?'
  const pair = 'Alex: What are microservices, and\nWhen would you not use them?'
  assert.deepEqual(await watch([...hold(initial, 3), ...hold(screen, 3), ...hold(pair, 3)]), [
    initial,
    'in production, How would you do that?',
    'What are microservices, and When would you not use them?',
  ])
  assert.equal(captionQuestion('You: With five people,\nAlex: What is a queue?'), 'What is a queue?')
})

test('a second caption containing only encouragement does not replace the question', async () => {
  const first = 'What is your biggest strength?'
  const asides = 'And take your time.\nThere’s no right answer, I just want to see how you think.'
  assert.deepEqual(await watch(hold(first + '\n' + asides, 4)), [first])
})
const top = 'Can you tell me about a time you had to explain something'
const end = 'technical to someone with no prior experience?'

test('a scrolled caption does not ask the end of a question again', async () => {
  const later = end + '\nTake your time, there is no rush at all.'
  assert.deepEqual(await watch([...hold(top + '\n' + end, 3), ...hold(later, 40)]), [top + ' ' + end])
  // The same when reading restarts with only the end on screen.
  const seen = new Set()
  await watch(hold(top + '\n' + end, 3), { seen })
  assert.deepEqual(await watch(hold(later, 5), { seen }), [])
})
test('a question longer than the caption box is asked as a whole', async () => {
  const rows = [
    'Imagine you have to move a payment system from one',
    'provider to another while customers keep buying, how',
    'would you plan that and what would you',
    'measure?',
  ]
  assert.deepEqual(
    await watch([
      rows[0],
      rows[0] + '\nprovider to ano',
      rows[1] + '\nwould you plan th',
      rows[2],
      ...hold(rows[3] + '\nFeel free to think out loud.', 3),
    ]),
    [rows.join(' ')],
  )
  // The last row came and went between two reads.
  assert.deepEqual(
    await watch([top + '\ntechnical to someone with no', ...hold('prior experience?\nTake your time.', 3)]),
    [top + ' ' + end],
  )
})
test('fixed text under the captions does not block or change a question', async () => {
  const fixed = '\nAny questions?\nWho can see your messages?\nType message here...'
  const asked = await watch(
    [
      '',
      '',
      ...['We have', 'We have a few', 'We have a few minutes'],
      ...hold('We have a few minutes left on the', 3),
      ...hold('We have a few minutes left on the clock.\nHow would you design a rate limiter?', 3),
      ...hold('I would start with a counter.\nWhat is a mutex?', 3),
    ].map((s) => s + fixed),
  )
  assert.deepEqual(asked, ['Any questions?', 'How would you design a rate limiter?', 'What is a mutex?'])
})
test('both parts of a two-part question are passed on in order', async () => {
  assert.deepEqual(await watch(hold('What was the hardest bug you fixed?\nHow did you find it?', 5)), [
    'What was the hardest bug you fixed?',
    'How did you find it?',
  ])
})
test('a follow-up can be asked again later, but a slide is asked once', async () => {
  const slide = 'What is binary search?\n'
  const again = 'Can you give me an example?'
  const asked = await watch([
    ...hold(slide + again, 3),
    ...hold(slide + 'Last year I moved our reports to a queue.', 20),
    ...hold(slide + again, 3),
    ...hold('', 5),
    ...hold(slide, 40),
  ])
  assert.deepEqual(asked, ['What is binary search?', again, again])
})
test('a long answer by the user stays theirs after the name scrolls away', async () => {
  const rows = [
    'Zane: I would keep the counters close to the users',
    'and do the cleanup in the background. After that I',
    'would add alerts. Do you want me to explain how the',
    'alerts would work for your team?',
  ]
  const screens = rows.slice(1).map((row, i) => rows[i] + '\n' + row)
  assert.deepEqual(
    await watch([...screens, ...hold(rows[3], 4), ...hold(rows[3] + '\nAlex: What is a mutex?', 3)], {
      me: 'Zane',
    }),
    ['What is a mutex?'],
  )
})
