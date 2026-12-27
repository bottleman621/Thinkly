import { detectQuestion } from './coach.ts'
import { headers } from './data.ts'

const toolbar =
  /^(?:[\d: ]+|(?:un)?mute|(?:start|stop) video|audio|video|security|participants(?: \(?\d+\)?)?|chats?|share( screen)?|record|reactions|raise hand|apps|view|more|leave|end|(?:(?:show|hide) )?captions|meeting info|whiteboards?|host tools|a[il] companion|who can see your messages\?.*|type message here.*)$/i
// Captions capitalize these words only where a sentence starts.
const opening =
  /^(?:How|What|Why|Which|Who|When|Where|Can|Could|Would|Should|Do|Does|Did|Is|Are|Have|Tell|Walk|Give|Explain|Describe|Compare|Define|Design|Write|Implement)(?:['’]\p{L}+)? (?:\p{Ll}|I\b)/u
const name =
  /^(?=\p{L})[\p{Lu}\p{Lo}][\p{L}\p{M}\p{N}.'’-]*(?: (?:[\p{Lu}\p{Lo}\p{N}(][\p{L}\p{M}\p{N}.'’()-]*|de|da|di|del|dos|du|la|van|von|der|den|bin|al|el)){0,3}$/u
const sentenceEnd = /(?<=[.!?？。])(?:\s+|$)/
const finished = /[.!?？。]$/

type Row = { raw: string; text: string; mine: boolean; labeled: boolean; gone: boolean; fixed: number }

function captionRows(text: string) {
  const all = text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  // A lowercase row is the end of a wrapped caption, never a button.
  const button = (s: string) => !/^\p{Ll}/u.test(s) && toolbar.test(s)
  const rows = all.filter((s) => !button(s))
  // React is both a Zoom button and something interviewers ask about.
  const react = rows.lastIndexOf('React')
  if (react >= 0 && all.some((s) => /^\p{L}/u.test(s) && button(s))) rows.splice(react, 1)
  return rows
}

function speakerLabel(row: string, me: string) {
  const [, who = '', rest = ''] = row.match(/^([^:]{1,40}):(?!\d)\s*(.*)$/) ?? []
  const mine =
    /^(?:You|Me)$|\((?:[Yy]ou|[Mm]e)\)$/.test(who) ||
    (!!who && who.toLowerCase() === me.trim().toLowerCase())
  return mine || name.test(who) ? { mine, rest } : null
}

// The last word of a live caption can still change.
const grew = (old: string, row: string) =>
  row.startsWith(old) || (row + ' ').startsWith(old.replace(/\s+\S+$/, '') + ' ')

/** The rows that were above this one until the caption scrolled. */
function scrolledAway(row: string, before: Row[], below: number) {
  const at = before.findIndex((old, i) => i > 0 && grew(old.raw, row))
  if (at > 0) return before.slice(0, at)
  // A short row can come and go between two reads.
  const rest = before.slice(0, before.length - below)
  const continues = rest.length > 1 && /^\p{Ll}/u.test(row) && !finished.test(rest.at(-1)!.raw)
  return continues && !grew(rest[0].raw, row) ? rest : []
}

/** The rows on screen, plus the last few that the same captions scrolled away. */
function readRows(text: string, before: Row[] = [], me = ''): Row[] {
  const now = captionRows(text)
  const same = now.findIndex((raw, i) => raw !== before[i]?.raw)
  const onScreen = (row: Row) => ({ ...row, gone: false })
  if (same < 0) return before.slice(0, now.length).map(onScreen)
  const room = Math.min(now.length, before.length) - same
  let below = 0
  while (below < room && now.at(-1 - below) === before.at(-1 - below)!.raw) below++
  const lost = scrolledAway(now[same], before.slice(same), below).slice(-8)
  const rows = [...before.slice(0, same).map(onScreen), ...lost.map((row) => ({ ...row, gone: true }))]
  let mine = rows.at(-1)?.mine ?? false
  for (let i = same; i < now.length; i++) {
    const raw = now[i]
    const label = speakerLabel(raw, me)
    if (label) mine = label.mine
    // Captions only change at the end, so text below a change is not a caption.
    const old = i < now.length - below ? null : before.at(i - now.length)
    const fixed = old ? old.fixed + Number(now.length - below > same) : 0
    rows.push({
      raw,
      text: label ? label.rest : raw,
      mine: mine && fixed < 2,
      labeled: !!label,
      gone: false,
      fixed,
    })
  }
  return rows
}

function startsSentence(row: Row, above?: Row) {
  if (row.mine || row.labeled) return true
  // OCR sometimes capitalizes the next line after a comma or conjunction.
  // Keep the condition or the first half of the question in the same turn.
  if (above && !above.mine && /(?:[,，]|\b(?:and|or|but))$/i.test(above.text)) return false
  if (opening.test(row.text)) return true
  if (!above || /^\p{Ll}/u.test(row.text)) return false
  return (row.fixed > 1 && above.fixed < 2) || (name.test(above.text) && /^\p{Lu}/u.test(row.text))
}

/** Join wrapped rows, without the user's own captions. */
function captionSentences(rows: Row[]) {
  const all: { text: string; gone: boolean }[] = []
  let open = false
  rows.forEach((row, i) => {
    if (startsSentence(row, rows[i - 1])) open = false
    if (row.mine) return
    for (const part of row.text.split(sentenceEnd).filter(Boolean)) {
      all.push({ text: open ? all.pop()!.text + ' ' + part : part, gone: row.gone })
      open = !finished.test(part)
    }
  })
  return all
}

/** Every question that ends on screen, newest (lowest) first. */
function captionQuestions(rows: Row[]) {
  // Without punctuation, scrolled rows would run into whatever is said next.
  const punctuated = rows.some((row) => /[.!?？。](?:\s|$)/.test(row.text))
  const all = captionSentences(punctuated ? rows : rows.filter((row) => !row.gone))
  const found = all.flatMap(({ text, gone }, i) => {
    // The end of a sentence whose start was never read.
    const leftover = punctuated && /^\p{Ll}/u.test(text)
    if (gone || (leftover && !/\s\S+\s.*[?？]$/.test(text)) || !detectQuestion(text)) return []
    return detectQuestion((all[i - 1]?.text ?? '') + '\n' + text) ?? []
  })
  return found.reverse()
}

export function captionQuestion(text: string, me = '') {
  return captionQuestions(readRows(text, [], me))[0] ?? null
}

const questionKey = (q: string) =>
  q
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
// A scrolled caption can leave only the end of a question on screen.
const covers = (old: string, key: string) => (' ' + old).endsWith(' ' + key)

export function monitor(
  getFrame: () => string | undefined,
  onQuestion: (q: string) => void,
  onError: () => void,
  seen = new Set<string>(),
  me = '',
) {
  const controller = new AbortController()
  const missed = new Map<string, number>()
  let failures = 0,
    previous: string[] = [],
    rows: Row[] = [],
    timer: number
  // About 20 seconds off screen, the same words are a new question.
  function forget(visible: string[]) {
    for (const old of seen) {
      const count = visible.some((key) => covers(old, key)) ? 0 : (missed.get(old) ?? 0) + 1
      missed.set(old, count)
      if (count < 15) continue
      seen.delete(old)
      missed.delete(old)
    }
  }
  function check(visible: string[]) {
    forget(visible.map(questionKey))
    const fresh = visible.filter((q) => ![...seen].some((old) => covers(old, questionKey(q))))
    // Two matching reads, passed on in the order they were asked.
    const steady = fresh.filter((q) => previous.includes(questionKey(q))).reverse()
    previous = fresh.map(questionKey)
    for (const q of steady) {
      seen.add(questionKey(q))
      onQuestion(q)
    }
  }
  async function read() {
    const image = getFrame()
    if (!image) {
      previous = []
      rows = []
    } else
      try {
        const bytes = Uint8Array.from(atob(image.split(',')[1]), (c) => c.charCodeAt(0))
        const response = await fetch('/api/captions', {
          method: 'POST',
          headers,
          body: bytes,
          signal: controller.signal,
        })
        if (!response.ok) throw Error()
        const { text } = await response.json()
        if (controller.signal.aborted) return
        failures = 0
        rows = readRows(text, rows, me)
        check(captionQuestions(rows))
      } catch {
        if (!controller.signal.aborted && ++failures >= 3) {
          onError()
          return
        }
      }
    if (!controller.signal.aborted) timer = window.setTimeout(read, 900)
  }
  void read()
  return () => {
    controller.abort()
    clearTimeout(timer)
  }
}
