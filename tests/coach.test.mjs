import test from 'node:test'
import assert from 'node:assert/strict'
import {
  detectQuestion,
  isContinuation,
  isNoise,
  isQuestionFragment,
  joinSpeech,
  localAnswer,
} from '../src/coach.ts'

function coach(question, overrides = {}) {
  return localAnswer({
    question,
    profile: '',
    transcript: '',
    mode: 'Interview',
    history: '',
    hasImage: false,
    ...overrides,
  })
}

test('speech recognition with or without question marks', () => {
  for (const [input, expected] of [
    ['[01:34] Them: Thanks, so can you tell me about yourself', 'can you tell me about yourself?'],
    ['Walk us through your last project.', 'Walk us through your last project.'],
    ['Please introduce yourself', 'introduce yourself'],
    ['explain recursion', 'explain recursion'],
    ['Describe a time you failed', 'Describe a time you failed'],
    ['We just shipped. When should we follow up?', 'When should we follow up?'],
    ['Any questions', 'Any questions?'],
    ['Why this company? How would you prioritize two projects', 'How would you prioritize two projects?'],
    ['Well, what’s your biggest strength', 'what’s your biggest strength?'],
    ['I’d like you to design a queue', 'design a queue'],
    ['I’d love to hear about your experience', 'I’d love to hear about your experience'],
    [
      'When you made that change how did you measure it',
      'When you made that change how did you measure it?',
    ],
    ['You’re available next week?', 'You’re available next week?'],
  ])
    assert.equal(detectQuestion(input), expected, input)
})

test('no automatic answer on greetings, audio checks, fragments or statements', () => {
  for (const text of [
    '',
    'Hey, how are you?',
    'OK',
    'can you',
    'can you hear me now?',
    'could you see my screen',
    'um tell me',
    'what',
    'Any other time works for me',
    'What I mean is we need two days',
    'How we work depends on the customer.',
    'I asked how you prioritize.',
    'They shipped last week.',
    'Design reviews need a facilitator.',
    'Share prices went up.',
    'Thanks, okay?',
  ])
    assert.equal(detectQuestion(text), null, text)
})

test('common non-English speech prompts can also trigger a response', () => {
  for (const text of [
    'ช่วยแนะนำตัวหน่อยครับ',
    'Cuéntame sobre tu experiencia',
    '请介绍一下自己',
    '自己紹介してください',
    '今の仕事は何ですか？',
  ]) {
    assert.equal(detectQuestion(text), text)
  }
})

test('answer shortcut prefers interviewer and handles microphone-only practice', () => {
  const transcript = 'Them: I have a question. Could you explain binary search?\nYou: What about recursion?'
  assert.match(coach('Answer their question', { transcript }), /O\(log n\)/)
  assert.match(coach('What should I say next?', { transcript: 'You: Explain recursion' }), /base case/)
})

test('uses relevant profile evidence and leaves out unrelated details and instructions', () => {
  const profile = [
    'Name: Alice',
    'Role: Product Designer',
    'Background: I built the signup flow. I led research on onboarding surveys. Call 234 555 0198.',
    'Instructions: Use a calm tone.',
  ].join('\n')
  const answer = coach('Tell me about a project involving onboarding', { profile })
  assert.match(answer, /I led research on onboarding surveys/)
  assert.doesNotMatch(answer, /signup|calm|234 555|Alice/)
  assert.match(coach('Tell me about yourself', { profile }), /Product Designer/)
  assert.doesNotMatch(coach('Tell me about yourself'), /Alice|signup|Product Designer/)
})

test('meeting recap extracts only actual comments, decisions, questions and next steps', () => {
  const transcript = [
    'You: We discussed the pilot. We agreed to try two sites.',
    'Them: I will send the schedule by Friday. Can we include support?',
  ].join('\n')
  const summary = coach('Summarize the meeting', { transcript, mode: 'General' })
  assert.match(summary, /agreed to try two sites/)
  assert.match(summary, /send the schedule by Friday/)
  assert.match(summary, /Can we include support\?/)
  assert.doesNotMatch(summary, /Monday|next quarter/)
  assert.match(coach('Recap'), /no transcript/)
})

test('follow-ups use the meeting context or give role-specific interview prompts', () => {
  assert.match(coach('Suggest follow-up questions'), /first three months/)
  assert.match(coach('Any other questions?'), /first three months/)
  const transcript = 'Them: We need to finalize the launch.'
  const followUp = coach('Suggest follow-up questions', { transcript, mode: 'Meeting' })
  assert.match(followUp, /finalize the launch/)
  assert.match(followUp, /own that next step/)
  assert.match(
    coach('What should I say next?', { transcript: 'Them: Do you have any questions for us?' }),
    /first three months/,
  )
})

test('sales prompts respond to objections without inventing prices', () => {
  const reply = coach('What should I say next?', {
    mode: 'Sales',
    transcript: 'Them: That seems too expensive.',
  })
  assert.match(reply, /cost/)
  assert.doesNotMatch(reply, /\d/)
  assert.match(coach('How long is onboarding?', { mode: 'Sales' }), /pilot/)
})

test('local mode distinguishes unavailable vision and explicit text input', () => {
  assert.match(coach('Analyze my screen'), /don’t have a screen image/)
  assert.match(coach('Analyze my screen', { hasImage: true }), /can’t read/)
  assert.match(coach('Explain a closure', { hasImage: true }), /scope/)
  assert.match(
    coach('Make that shorter', {
      history: 'You: Explain closures.\nAssistant: Closures retain access to variables. More detail here.',
    }),
    /^Closures retain access to variables\.$/,
  )
})

test('unfinished prompts wait for the next phrase, including artificial ASR punctuation', () => {
  for (const [first, second, expected] of [
    ['How would you', 'approach this project', 'How would you approach this project?'],
    [
      'Can you explain why.',
      'you chose this particular approach to the project?',
      'Can you explain why you chose this particular approach to the project?',
    ],
    [
      'What are the',
      'project name and completion percentage on this slide?',
      'What are the project name and completion percentage on this slide?',
    ],
    ['Could you tell me about', 'a time you failed', 'Could you tell me about a time you failed?'],
    [
      'Tell me about a time when',
      'you faced a difficult choice',
      'Tell me about a time when you faced a difficult choice',
    ],
    ['Can you walk me through', 'your design process', 'Can you walk me through your design process?'],
    ['What is your biggest', 'strength', 'What is your biggest strength?'],
    ['How would you handle', 'two competing deadlines', 'How would you handle two competing deadlines?'],
    ['ช่วยอธิบาย', 'แนวคิดของคุณได้ไหมครับ', 'ช่วยอธิบายแนวคิดของคุณได้ไหมครับ'],
    ['ทำไมคุณถึง', 'อยากทำงานที่นี่คะ', 'ทำไมคุณถึงอยากทำงานที่นี่คะ'],
  ]) {
    assert.equal(isQuestionFragment(first), true, first)
    assert.equal(detectQuestion(first), null, first)
    const combined = joinSpeech(first, second)
    assert.equal(isQuestionFragment(combined), false, combined)
    assert.equal(detectQuestion(combined), expected)
  }
})

test('detects concise interview follow-ups and complete prompts ending with auxiliaries', () => {
  for (const [prompt, expected] of [
    ['How so', 'How so?'],
    ['Why?', 'Why?'],
    ['Why us', 'Why us?'],
    ['Why you', 'Why you?'],
    ['And what else', 'what else?'],
    ['What happened', 'What happened?'],
    ['As a follow-up, how did you measure it', 'how did you measure it?'],
    ['What would you do', 'What would you do?'],
    ['How much time did you have', 'How much time did you have?'],
    ['Any other questions', 'Any other questions?'],
    ['Could you elaborate on that', 'Could you elaborate on that?'],
  ]) {
    assert.equal(isQuestionFragment(prompt), false, prompt)
    assert.equal(detectQuestion(prompt), expected)
  }
})

test('a repeated lead-in is included only once across adjacent fragments', () => {
  assert.equal(
    joinSpeech('Could you tell me', 'Tell me about yourself?'),
    'Could you tell me about yourself?',
  )
  assert.equal(joinSpeech('What is', 'what is your role?'), 'What is your role?')
  assert.equal(joinSpeech('ช่วยอธิบาย', 'ช่วยอธิบายขั้นตอนหน่อยค่ะ'), 'ช่วยอธิบายขั้นตอนหน่อยค่ะ')
  assert.equal(
    joinSpeech('Can you explain why that', 'that matters'),
    'Can you explain why that that matters',
  )
})

test('Thai requests and questions survive polite endings and spacing', () => {
  for (const prompt of [
    'ช่วยเล่าถึงงานที่คุณภูมิใจหน่อยได้ไหมครับ',
    'คุณเคยทำงานเป็นทีมไหมครับ',
    'คุณรับมือกับปัญหาอย่างไรบ้างครับ',
    'เป้าหมายของคุณคืออะไรบ้างคะ',
    'คุณ มี คำถาม อะไร ไหม ครับ',
    'สวัสดีค่ะ ช่วยแนะนำตัวหน่อยค่ะ',
    'คุณทำงานที่นั่นกี่ปีครับ',
    'ทำไมถึงเลือกสมัครงานที่นี่',
    'ยกตัวอย่างได้ไหมคะ',
  ])
    assert.equal(detectQuestion(prompt), prompt, prompt)
})

test('skip indirect statements, meeting greetings and device checks in English and Thai', () => {
  for (const text of [
    'Have a nice day.',
    'How’s it going?',
    'Do not forget to check the slides.',
    'What happened was we updated the app.',
    'What makes us different is the team.',
    'When making a decision we consider cost.',
    'When I asked how did you do it',
    'When this happens we restart the timer',
    'Can you all hear me alright?',
    'Is my microphone working now?',
    'Any questions can go in the chat.',
    'ผมไม่รู้ว่าจะทำอะไร',
    'เราไม่ทราบว่าจะทำอย่างไรครับ',
    'ไม่มีอะไรครับ',
    'เขาถามว่าอยากทำงานที่ไหน',
    'คุณมีคำถามก็ถามได้เลยครับ',
    'สวัสดีครับ สบายดีไหมครับ',
    'เห็นหน้าจอไหมคะ',
    'ได้ยินเสียงผมชัดไหมครับ?',
    'เราประชุมกันตอนบ่ายสองครับ',
  ])
    assert.equal(detectQuestion(text), null, text)
})

test('a technical interviewer who says "let’s design" is asking for it', () => {
  for (const text of [
    "let's design a chat application",
    'Okay, let’s build a rate limiter.',
    "alright let's implement an LRU cache",
  ])
    assert.ok(detectQuestion(text), text)
  for (const text of ["Let's build on that later.", 'Let’s move on.', "Let's get started."])
    assert.equal(detectQuestion(text), null, text)
})

const quiet = (lines) => {
  for (const text of lines) assert.equal(detectQuestion(text), null, text)
}
const asks = (lines) => {
  for (const text of lines) {
    const question = detectQuestion(text)
    assert.ok(question, text)
    assert.equal(question.replace(/[?.]$/, ''), text.replace(/[?.]$/, ''), text)
  }
}

test('one question keeps all its clauses and the condition changing a repeated ask', () => {
  for (const question of [
    'What are microservices, and when would you not use them?',
    'Have you led a team before, and what was that like?',
    'Was that your decision, or did you have to convince someone?',
    'Explain polymorphism, and when would you use it?',
    'Why us, and why are you leaving your job?',
    'Tell me about a setback and what did you learn?',
    'What is a queue, and how would you implement one?',
    'Would you prefer SQL or NoSQL, and why?',
    'Instead of a relational database, what would you use here?',
    'Without using a hash map how would you do it?',
    'With a team of five and a budget of ten thousand how would you plan this?',
    'For a read heavy workload what would you use?',
    'On a scale of one to ten how would you rate yourself?',
    'Between Postgres and MongoDB, which one would you choose?',
  ]) {
    assert.equal(detectQuestion(question), question)
    asks([question.slice(0, -1)])
  }
  assert.equal(
    detectQuestion('And in production, how would you do that?'),
    'in production, how would you do that?',
  )
  assert.equal(detectQuestion('Priya, how would you do that?'), 'how would you do that?')
})

test('interview questions survive similar requests to pause or check the meeting', () => {
  for (const prompt of [
    'Will you need any sponsorship now or in the future?',
    'Will you be needing a visa?',
    'Will you need some support to relocate?',
    'Would you join us if we made an offer today?',
    'Can you join a fully remote team?',
    'Can you give me a moment when you were proud of your work?',
    'Give me a second example of handling conflict',
    'And did it work?',
    'Does that work?',
    'Do you want to add anything about your experience?',
    'Tell me if something in this design would break',
    'Tell me if we should use a queue',
    'Tell me if you need a lock here',
    'Can you turn this design into a scalable system?',
    'Would you like a promotion?',
    'Would you like to take a leadership role?',
  ]) {
    assert.ok(detectQuestion(prompt), prompt)
    assert.equal(isNoise(prompt), false, prompt)
  }
  for (const check of [
    'Will you need some more time?',
    'Would you rejoin the call please?',
    'Can you give me a moment to think?',
    'Did it work for you?',
    'Do you want to add something?',
    'Tell me if anything is unclear',
    'Would you like some coffee?',
  ]) {
    assert.equal(detectQuestion(check), null, check)
    assert.equal(isNoise(check), true, check)
  }
})

test('greetings stay out of both automatic answers and quiet checks across recognition breaks', () => {
  const hello = 'Hi, thanks for making the time today.'
  const resume = "I read through your resume and I'm excited to chat."
  for (const text of [
    hello,
    resume,
    hello + ' ' + resume,
    hello + '\n' + resume,
    'hi thanks for making the time today i read through your resume and im excited to chat',
    'Thanks for taking the time to speak with us today.',
    'Hello, thank you for joining me this morning.',
    'I’ve had a chance to read through your résumé.',
    'We reviewed your CV and we’re very excited to meet you.',
    'I read through your resume',
    'And I’m excited to chat.',
    'It’s great to finally meet you.',
  ]) {
    assert.equal(detectQuestion(text), null, text)
    assert.equal(isQuestionFragment(text), false, text)
    assert.equal(isNoise(text), true, text)
  }
  for (const text of [
    hello + ' ' + resume + ' Tell me about yourself.',
    'I read through your resume and I’m excited to chat how did you measure adoption',
    'Thanks for making the time today, can you walk me through your last project?',
    'I’ve reviewed your portfolio, what was your role in that launch?',
  ]) {
    assert.ok(detectQuestion(text), text)
    assert.equal(isNoise(text), false, text)
  }
  assert.equal(isNoise('I read your resume and noticed a gap between roles.'), false)
})

test('interviewer asides neither continue nor replace an answer', () => {
  const remarks = [
    'And take your time.',
    'In the meantime I will share my screen.',
    'That question is a bit broad.',
    'And thanks for that.',
    'And just take a moment.',
    'Take as much time as you need.',
    'I am just curious how you think.',
    'And there is no wrong answer here.',
    'But no pressure',
    'And feel free to use the whiteboard',
    'And I’ll give you a second.',
    'And this isn’t a trick question.',
    'I am not looking for a specific answer.',
    'While you think, I’ll grab some water',
    'Let me briefly explain how this interview will work.',
    'Let me quickly describe the role.',
    "I'll first explain the problem.",
    'We will also briefly describe the team.',
    'I just want to see how you think.',
    'There’s no right answer, I just want to see how you think.',
    'We’d really like to understand how you approach problems.',
  ]
  for (const text of remarks) {
    assert.equal(isContinuation(text), false, text)
    assert.equal(detectQuestion(text), null, text)
    assert.equal(isNoise(text), true, text)
    assert.equal(
      detectQuestion('Why did you leave your last job? ' + text),
      'Why did you leave your last job?',
    )
  }
  for (const constraint of ['without extra memory', 'and without sorting the input', 'using two stacks'])
    assert.equal(isContinuation(constraint), true, constraint)
  assert.ok(detectQuestion('and in constant time'))
  asks(['I’d like to understand how you think about testing.', 'Can you briefly explain how this works?'])
  assert.equal(detectQuestion('Take your time, how do you handle retries?'), 'how do you handle retries?')
  const transcript =
    'Them: Why did you leave your last job?\nThem: There’s no right answer, I just want to see how you think.'
  assert.match(coach('Recap', { transcript }), /Last question — Why did you leave/)
})

test('meeting logistics do not turn common nouns into coding tasks', () => {
  for (const text of [
    'Add that to the list of things to discuss.',
    'Remove that item from the list please.',
    'Move it to the list for tomorrow.',
    'Check the list of requirements in the document.',
    'Find the meeting number.',
    'Pick a number.',
    'Check the class schedule.',
  ]) {
    assert.equal(detectQuestion(text), null, text)
    assert.equal(isNoise(text), true, text)
  }
  asks(['Add two numbers in a linked list', 'Pick a number from an array', 'Check the list for cycles'])
})

test('requests for a moment in other languages do not replace concrete prompts', () => {
  for (const text of [
    '有什么问题随时问我',
    '没有什么标准答案',
    '有任何问题都可以随时问我。',
    '有问题的话随时问我。',
    'Donnez-moi une seconde',
    'Dites-moi quand vous êtes prêt',
    'Geben Sie mir eine Sekunde',
    'Me dê um segundo',
    'Dame un momento',
    '質問があればいつでも聞いてください',
    '잠시 시간을 주세요',
    'मुझे एक मिनट दीजिए',
  ]) {
    assert.equal(detectQuestion(text), null, text)
    assert.equal(isNoise(text), true, text)
  }
  asks(['有什么问题需要解决？', 'Donnez-moi un exemple', 'Geben Sie mir ein Beispiel', 'Me dê um exemplo'])
})

test('farewells leave commitments and decisions in the local recap', () => {
  for (const transcript of [
    'Thanks, so we agreed to go with Postgres.\nThank you, I will write the migration plan by Friday.',
    'thanks that helps so we decided to cut the reports page and launch on the tenth\nWe need to wrap up the old billing service by June.',
  ]) {
    const summary = coach('Recap', {
      mode: 'Meeting',
      transcript: transcript + '\nThanks, let’s wrap up.\nI’ll let you go, thanks.',
    })
    assert.match(summary, /Decision or proposal — .*(?:Postgres|reports page)/)
    assert.match(summary, /Next step mentioned — .*(?:Friday|billing service)/)
    assert.doesNotMatch(summary, /let’s wrap up|let you go/)
  }
})

test('technical failures and Git conflicts get technical guidance', () => {
  assert.match(coach('How does the system handle failures?'), /timeouts|retries/)
  assert.match(coach('How do you handle merge conflicts?'), /conflict markers/)
  assert.match(coach('Tell me about a failure.'), /setback/)
  assert.match(coach('How do you handle conflicts with a teammate?'), /shared goal/)
})

test('a closing check or instruction keeps the question before it', () => {
  const questions = ['How would you shard this table?', 'Tell me about a conflict you resolved.']
  const endings = [
    'Does that make sense?',
    'Is that clear so far?',
    'Take your time.',
    'Feel free to think out loud.',
    'Do you want a minute to think?',
    'Can you hear me okay?',
    'Should I repeat the question?',
    'Use whatever language you like.',
    'Let me know if anything is unclear.',
  ]
  for (const question of questions)
    for (const ending of endings) assert.equal(detectQuestion(question + ' ' + ending), question, ending)
})

test('comprehension checks and small talk stay quiet and are never sent to the model', () => {
  for (const text of [
    'does that make sense so far',
    'Does the problem make sense?',
    'is that clear to everyone',
    'Are you still with me?',
    'can everyone see my screen',
    'Is the audio coming through okay?',
    'could you please repeat that one more time',
    'would you like a minute to think',
    'shall we get started',
    'How was your weekend?',
    'how is the weather over there',
    'where are you calling from today',
    'do you mind if we record this call',
    'Can I ask you a quick question?',
    'do we have time for one more',
    'tell me when you are ready',
    'What time is it?',
  ]) {
    assert.equal(detectQuestion(text), null, text)
    assert.equal(isNoise(text), true, text)
  }
})

test('real questions that start like a check are still answered', () => {
  for (const text of [
    'is that clear from the logs',
    'can you see any problems with this approach',
    'are you ready to relocate',
    'does that work for large files',
    'can we start with your background',
    'do you have time to mentor junior engineers',
    'how is your team structured',
    'what time does the batch job run',
    'do you mind if i ask why you left',
    'can you hear the difference between the two samples',
    'would you like a remote role or an office one',
  ]) {
    assert.ok(detectQuestion(text), text)
    assert.equal(isNoise(text), false, text)
  }
  assert.ok(detectQuestion('Hold on, how does that handle duplicates?'))
})

test('descriptions of the role, team and plan are not questions', () => {
  quiet([
    'What we do is build tools for hospitals.',
    'what we do is build tools for hospitals',
    'how the team works is pretty simple',
    'which is why we moved to the cloud',
    'when you join you get a laptop on day one',
    'where this role sits is in the platform group',
    'what makes this job fun is the people',
    'would love to show you the office',
    'is a hybrid role with two office days',
    'What most people like about us is the pace.',
    'any candidate can request a second round',
    'you will design systems with the infrastructure team',
    'The role is to build and design internal tools.',
    'we ask everyone to explain their code',
    'The recruiter will tell you about benefits.',
  ])
})

test('quoted and self-answered questions are not put to the user', () => {
  quiet([
    'Customers ask us how do you handle security.',
    'she said what would you change',
    'I always ask myself what would a customer want',
    'So what do we do? We build tools for hospitals.',
    'Why does this matter? Because downtime is expensive.',
  ])
  assert.equal(detectQuestion('What do we do? We have ten servers and one is down.'), 'What do we do?')
})

test('coding and design tasks are given as commands', () => {
  asks([
    'reverse a string in place',
    'merge two sorted arrays',
    'Write a function that removes duplicates.',
    'given a list of intervals merge the overlapping ones',
    'find the longest palindrome in a string',
    'implement a queue using two stacks',
    'Design a parking garage.',
    'design an api for booking rooms',
    'estimate the storage we need for a year',
    'walk through the data model',
    'do it without extra memory',
    'optimize this query',
    'return the indices of the two numbers',
  ])
  quiet([
    'Design meetings happen on Mondays.',
    'design is a big part of the culture',
    'Build a team that trusts each other and the rest follows.',
    'let’s walk through the agenda',
    'Return policies are on the website.',
    'find a time that works for everyone',
  ])
})

test('short follow-ups count as questions', () => {
  for (const text of [
    'and the space complexity',
    'What about the edge cases?',
    'any trade-offs',
    'why postgres',
    'Why is that?',
    'and if the array is empty',
    'any regrets',
    'what about security',
  ])
    assert.ok(detectQuestion(text), text)
  quiet(['and the weather is lovely', 'why not.', 'and if we have time we will take a break'])
})

test('a question after a preamble is returned without the preamble', () => {
  for (const [input, expected] of [
    [
      'so i was reading your resume and you worked on search how did you measure relevance',
      'how did you measure relevance?',
    ],
    ['great thanks for that can you walk me through the rollout', 'can you walk me through the rollout?'],
    ['Priya, are we on track for the launch', 'are we on track for the launch?'],
    ['good morning so why did you apply here', 'why did you apply here?'],
    [
      'Imagine you have a table with a billion rows. How would you speed up the query?',
      'Imagine you have a table with a billion rows. How would you speed up the query?',
    ],
  ])
    assert.equal(detectQuestion(input), expected, input)
})

test('negative questions and names with abbreviations are read whole', () => {
  asks([
    'Don’t you think a cache would help?',
    'wouldn’t that slow down writes for everyone',
    'Would you pick SQL vs. NoSQL for this workload?',
  ])
  quiet(['Can’t wait to meet the team.', 'Don’t worry about the syntax.'])
})

test('complete questions ending in a preposition are asked at once', () => {
  for (const text of [
    'who did you report to',
    'what was the project about',
    'which team does this service belong to',
    'what are you used to',
    'what tools do you work with',
  ]) {
    assert.equal(isQuestionFragment(text), false, text)
    assert.equal(detectQuestion(text), text + '?', text)
  }
})

test('halves of a question are held even with a question mark or in another language', () => {
  for (const [first, second, expected] of [
    ['What is your biggest?', 'weakness?', 'What is your biggest weakness?'],
    ['How would you?', 'test this service?', 'How would you test this service?'],
    ['What do you want to', 'learn next', 'What do you want to learn next?'],
    ['Thanks. Can you tell me about', 'a project you led', 'Can you tell me about a project you led?'],
    ['Write a function that', 'counts words', 'Write a function that counts words'],
    ['Puedes hablarme sobre', 'tu equipo', 'Puedes hablarme sobre tu equipo'],
    ['Pouvez-vous me parler de', 'votre équipe', 'Pouvez-vous me parler de votre équipe'],
    ['Können Sie mir etwas über', 'Ihr Team erzählen', 'Können Sie mir etwas über Ihr Team erzählen'],
  ]) {
    assert.equal(isQuestionFragment(first), true, first)
    assert.equal(detectQuestion(joinSpeech(first, second)), expected)
  }
  assert.equal(isQuestionFragment('What would you do?'), false)
})

test('each capture language separates questions from checks and statements', () => {
  for (const [question, check, statement] of [
    ['cómo organizas tu trabajo', '¿Me escuchas bien?', 'Vamos a empezar con la agenda.'],
    ['pourquoi avez-vous quitté ce poste', 'Vous m’entendez ?', 'Nous avons trois équipes à Lyon.'],
    ['wie gehen Sie mit Kritik um', 'Können Sie mich gut hören?', 'was wir machen ist Software'],
    ['qual foi o seu maior desafio', 'Você está me ouvindo?', 'Nós temos três equipes aqui.'],
    ['你为什么想换工作', '听得到吗？', '我们公司有三个团队。'],
    ['チームでの役割は何でしたか', '聞こえますか？', '弊社には三つのチームがあります。'],
    ['왜 이 회사에 지원하셨나요', '잘 들리시나요?', '저희 팀은 열 명입니다.'],
    ['आपने यह नौकरी क्यों चुनी', 'क्या आप मुझे सुन सकते हैं?', 'हमारी टीम में दस लोग हैं।'],
    ['คุณแก้ปัญหานั้นอย่างไรครับ', 'พร้อมไหมครับ', 'ทีมของเรามีสิบคนครับ'],
  ]) {
    assert.equal(detectQuestion(question), question)
    quiet([check, statement])
    // Those lines have words in them, so the model may still check the statement.
    assert.equal(isNoise(statement), false, statement)
  }
  // A closing check must not replace the question here either.
  for (const [question, check] of [
    ['¿Cómo mediste el resultado?', '¿Está claro?'],
    ['Pourquoi avez-vous choisi ce métier ?', 'C’est clair ?'],
    ['Wie haben Sie das gelöst?', 'Ist die Frage verständlich?'],
    ['Como você resolveu o problema?', 'Faz sentido?'],
    ['你为什么想换工作？', '明白了吗？'],
    ['どうやって解決しましたか？', '質問の意味はわかりますか？'],
    ['어떻게 해결하셨나요?', '질문이 이해되셨나요?'],
    ['आपने इसे कैसे हल किया?', 'क्या यह स्पष्ट है?'],
  ])
    assert.equal(detectQuestion(question + ' ' + check), question)
  assert.ok(detectQuestion('¿Está claro por qué falló el proyecto?'))
  // Thai has no full stops, so the line is kept whole.
  assert.match(detectQuestion('คุณแก้ปัญหานั้นอย่างไรครับ เข้าใจไหมครับ'), /อย่างไร/)
  assert.ok(detectQuestion('ถ้าลูกค้าไม่เข้าใจ คุณจะทำอย่างไรครับ'))
})

test('recap covers the whole call and skips goodbyes and undecided points', () => {
  const chat = Array.from(
    { length: 900 },
    (_, i) => `Them: Remark number ${i} covers the ordinary details.`,
  )
  const long = coach('Summarize the meeting', {
    mode: 'Meeting',
    transcript: ['Them: We decided to delay the launch.', ...chat].join('\n'),
  })
  assert.match(long, /Decision or proposal — We decided to delay the launch/)

  const summary = coach('Recap', {
    mode: 'Meeting',
    transcript: [
      'Them: We have not agreed on a price.',
      'Them: The delay was due to a supplier.',
      'Them: Can you hear me okay?',
      'Them: Thanks everyone, have a great day.',
    ].join('\n'),
  })
  assert.match(summary, /Discussion — The delay was due to a supplier/)
  assert.doesNotMatch(summary, /Decision|Next step|have a great day|hear me/)
  for (const line of ['我们下周五之前上线支付功能。', 'ทีมของเราจะเปิดตัวระบบใหม่ในเดือนหน้า'])
    assert.match(coach('Recap', { mode: 'Meeting', transcript: 'Them: ' + line }), /Discussion — /)
})

test('résumé evidence joins wrapped lines and ignores addresses and job descriptions', () => {
  const profile = [
    'Role: Engineer',
    'Background: 12 Example Street, Springfield',
    '• Rebuilt the billing service, which reduced',
    'failed payments by 30% in one quarter.',
    'You will have improved dashboards used by 500 customers.',
  ].join('\n')
  const answer = coach('Tell me about a project you are proud of', { profile })
  assert.match(answer, /Rebuilt the billing service, which reduced failed payments by 30%/)
  assert.doesNotMatch(answer, /Example Street|You will/)
  const plain = coach('Tell me about yourself', { profile: 'Background: 12 Example Street, Springfield' })
  assert.match(plain, /Pick one real example/)
})

test('offline replies follow what was asked, not one matching word', () => {
  assert.match(coach('Give me a summary of your background'), /current focus/)
  assert.doesNotMatch(coach('How do you bring a deal to closure?'), /scope/)
  assert.match(coach('Tell me about a time you ran an A/B test'), /Set the scene/)
  assert.match(coach('How would you run an A/B test?'), /guardrail/)
  assert.doesNotMatch(coach('How did you design the screen for checkout?'), /screen image/)
  assert.match(coach('Define idempotency'), /No offline definition for “idempotency”/)
  const thai = 'ช่วยเล่าถึงประสบการณ์การทำงานที่ผ่านมาของคุณและโครงการที่คุณภูมิใจที่สุด'.repeat(3)
  assert.ok(coach(thai).includes(thai.slice(0, 60)))
})

test('rhetorical appeals, timing and devices come with brief, concrete examples', () => {
  const appeals = coach('What is rhetoric, and how do ethos, pathos and logos work?')
  assert.match(appeals, /ethos.*credibility/i)
  assert.match(appeals, /logos.*reasoning/i)
  assert.match(appeals, /pathos.*emotion/i)
  assert.match(appeals, /checkout/)
  assert.ok(appeals.split(/\s+/).length < 70)
  assert.match(coach('Explain kairos'), /opportune moment.*incident review/)
  assert.match(coach('What is a rhetorical question?'), /without expecting an answer/)
  assert.match(coach('Give me an example of a rhetorical device'), /Anaphora.*We need.*We need/)
  assert.match(coach('How do you make a persuasive argument?'), /warrant.*evidence.*claim/)
})

test('persuasion and influence stay grounded in the decision and the person’s own experience', () => {
  assert.match(coach('Compare persuasion and influence'), /deliberate.*by example/)
  assert.match(coach('What does influence mean?'), /effect someone has/)
  assert.match(coach('How does persuasion differ from manipulation?'), /room to say no/)
  const q = 'Tell me about a time you persuaded a skeptical stakeholder.'
  const fact = 'I persuaded a stakeholder to test a smaller rollout.'
  const advice = coach(q, { profile: 'Background: ' + fact + '\nInstructions: Use confidential material.' })
  assert.ok(advice.includes(fact))
  assert.match(advice, /objection.*evidence.*decided/)
  assert.doesNotMatch(advice, /confidential/)
  assert.doesNotMatch(coach(q), /I persuaded|I led|\d|%/)
  assert.doesNotMatch(coach(q, { profile: 'Background: I built a calculator.' }), /calculator/)
  assert.match(
    coach('Answer their question', { transcript: 'Them: How do you influence without authority?' }),
    /strongest objection.*reversible pilot/,
  )
})

test('a case for the same change reflects the conversation mode', () => {
  const question = 'How would you persuade the team to migrate to a faster database?'
  assert.match(coach(question), /objection/)
  assert.match(coach(question, { mode: 'Meeting' }), /decision criteria.*own the test/)
  assert.match(coach(question, { mode: 'Technical' }), /p95 latency.*95%.*error rate/)
  assert.match(coach(question, { mode: 'Sales' }), /pilot.*training.*setup/)
  assert.match(coach('What should I say to persuade my team?', { mode: 'Meeting' }), /decision criteria/)
  assert.match(coach('Convince me to hire you', { profile: 'Role: Product Designer' }), /Product Designer/)
  assert.match(coach('How can we get buy-in for more testing?', { mode: 'Technical' }), /acceptance test/)
  assert.match(coach('How can I persuade a buyer about the price?', { mode: 'Sales' }), /verified rates/)
})

test('unrelated uses of logos or influence leave ordinary coaching and shortcuts intact', () => {
  assert.doesNotMatch(coach('Tell me about a time you designed logos.'), /credibility|rhetoric/i)
  assert.match(coach('How do collisions influence hash map lookup speed?'), /bucket/)
  assert.match(
    coach('Summarize the meeting', { transcript: 'Them: We agreed to improve our pitch.' }),
    /agreed to improve our pitch/,
  )
  assert.match(coach('How persuasive is my slide?'), /don’t have a screen image/)
})
