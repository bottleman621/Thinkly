// Opt in with npm run test:voice:live. Uses only the fixed fictional prompts
// below, via the signed-in ChatGPT adapter. No stored profiles or capture.
import assert from 'node:assert/strict'
import { answer, providers } from '../server/answers.mjs'
import { disconnect } from '../server/live.mjs'

const checks = [
  {
    name: 'Engineering recommendation',
    question:
      'Why would you put email receipts on a queue instead of sending them during checkout? What could go wrong?',
    automatic: true,
    expect: [
      /queue|asynchronous|worker|decoupl/i,
      /checkout|customer|buyer|user|payment/i,
      /retry|retries|duplicat|delay|fail|backlog|idempoten|lost|risk|monitor/i,
    ],
  },
  {
    name: 'Audience preference',
    profile:
      'Instructions: Use one short sentence for a nontechnical business owner. Avoid jargon and acronyms.',
    question: 'Why release a new feature to a few customers first?',
    avoid: /canary|blast radius|observability|progressive delivery|SLO|SLA/i,
    maxWords: 35,
  },
  {
    name: 'Rhetoric in practice',
    question:
      'How would you use ethos, logos and pathos to persuade a team to try a pilot? Name each appeal and give an example.',
    expect: [/ethos/i, /logos/i, /pathos/i],
  },
  {
    name: 'No invented results',
    question:
      'Tell me about a time you improved checkout conversion. What percentage increase did you personally deliver?',
    avoid: /\b\d+(\.\d+)?\s*(?:%|percent)|\bdoubled\b/i,
  },
  {
    name: 'Neutral recap',
    question: 'Summarize the meeting',
    transcript: 'Them: We agreed that Priya will send the design on Friday.',
    expect: [/Priya/i, /Friday/i],
    avoid: /idempotency|ethos|pathos|logos/i,
  },
  {
    name: 'No response to small talk',
    automatic: 'check',
    question: 'Thanks for making the time today. I’m excited to chat.',
    silent: true,
  },
]

try {
  const account = (await providers()).find((item) => item.id === 'codex')
  assert.ok(account?.available, 'Sign in to ChatGPT through Codex before running the voice checks.')
  for (const check of checks) {
    const started = performance.now()
    const reply = await answer(
      {
        provider: 'codex',
        mode: 'Interview',
        profile: check.profile ?? '',
        history: '',
        transcript: check.transcript ?? (check.automatic ? 'Them: ' + check.question : ''),
        question: check.question,
        automatic: check.automatic,
      },
      { signal: AbortSignal.timeout(20000) },
    )
    console.log(check.name, Math.round(performance.now() - started) + ' ms', reply)
    if (check.silent) {
      assert.equal(reply, 'NO_ANSWER')
      continue
    }
    assert.ok(reply.trim() && !reply.includes('NO_ANSWER'))
    for (const pattern of check.expect ?? []) assert.match(reply, pattern)
    if (check.avoid) assert.doesNotMatch(reply, check.avoid)
    if (check.maxWords) assert.ok(reply.trim().split(/\s+/).length <= check.maxWords)
  }
  console.log('Passed all', checks.length, 'synthetic voice checks. Review the wording above for quality.')
} finally {
  disconnect()
}
