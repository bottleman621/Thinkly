import { onMac, post } from './mac.ts'
export type Provider = { id: string; name: string; available: boolean; detail: string }
export type Source = 'tab' | 'screen' | 'mic' | 'manual'
export type Mode = 'Interview' | 'Meeting' | 'Sales' | 'Technical'
export const modes: Mode[] = ['Interview', 'Meeting', 'Sales', 'Technical']
export type Profile = { name: string; role: string; background: string; instructions: string }
export type Line = { text: string; at: number; speaker: 'Them' | 'You' }
export type Reply = {
  question: string
  text: string
  engine: string
  saved?: boolean
  seconds?: string
  warning?: string
  /** Kept because the interviewer moved on or the connection dropped. */
  cut?: boolean
}
export type Session = {
  id: string
  title: string
  mode: Mode
  started: number
  duration: number
  lines: Line[]
  replies: Reply[]
  summary?: string
}
export const local: Provider = {
  id: 'local',
  name: 'Local coach',
  available: true,
  detail: 'Offline tips and recaps',
}
export const initialProfile: Profile = { name: '', role: '', background: '', instructions: '' }
export const sample = {
  id: 'sample',
  title: 'Product design interview',
  mode: 'Interview' as Mode,
  started: 0,
  duration: 104,
  lines: [
    {
      at: 12,
      speaker: 'Them',
      text: 'Thanks for joining us today! Could you start by telling me a little about yourself?',
    },
    {
      at: 23,
      speaker: 'You',
      text: 'Of course. I’m a product designer with five years of experience, mostly working on onboarding and growth for SaaS products.',
    },
    {
      at: 94,
      speaker: 'Them',
      text: 'Can you walk me through a time you used data to make a design decision?',
    },
  ] as Line[],
  replies: [
    {
      question: 'How did data shape your design?',
      text: 'I noticed that 40% of new users dropped off during onboarding. In five usability tests, I saw people get stuck on workspace setup. They were being asked for details they didn’t have yet. I moved those fields to a later step and ran an A/B test with our growth team. In four weeks, completion rose from 60% to 78%.',
      engine: 'Sample answer',
    },
  ] as Reply[],
}
export const demoProfile =
  'Fictional practice interview. A product designer with five years in SaaS. In the last role, 40% dropped off. Five usability tests showed confusion at workspace setup. Deferred optional fields and ran an A/B test with growth. Completion rose from 60% to 78% in four weeks.'
export const clock = (s: number) =>
  [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60]
    .slice(s >= 3600 ? 0 : 1)
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
export const formatLines = (lines: Line[]) => lines.map((l) => l.speaker + ': ' + l.text).join('\n')
// A history array can contain older, incomplete records. Anything else needs
// an exact backup before a new save can replace it, even if it parses as JSON.
function storedValue(key: string) {
  let saved = localStorage.getItem('thinkly.' + key)
  if (key !== 'demo') saved ??= localStorage.getItem('sonora.' + key)
  if (saved === null) return null
  try {
    const parsed = JSON.parse(saved)
    if (key !== 'history' || Array.isArray(parsed)) return parsed
  } catch {
    // Preserve the original text below.
  }
  const base = 'thinkly.unreadable.' + key
  if (key === 'history') {
    let backup = base
    for (let i = 1; ; i++) {
      const previous = localStorage.getItem(backup)
      if (previous === null) localStorage.setItem(backup, saved)
      if (previous === null || previous === saved) break
      backup = base + '.' + i
    }
    // Avoid exposing an older sonora.history after moving the current one.
    localStorage.setItem('thinkly.history', '[]')
  } else {
    localStorage.setItem(base, saved)
    removeLocal(key)
  }
  return null
}
export function readLocal<T>(key: string, fallback: T): T {
  try {
    return storedValue(key) ?? fallback
  } catch {
    return fallback
  }
}
export function writeLocal(key: string, value: unknown) {
  // A smaller replacement may fit even if the backup didn't. Let any backup
  // failure propagate so the caller retains the new session for export/retry.
  if (key === 'history') storedValue(key)
  localStorage.setItem('thinkly.' + key, JSON.stringify(value))
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const number = (value: unknown) => (Number.isFinite(value) ? (value as number) : 0)
const withText = <T extends { text: string }>(items: unknown) =>
  (Array.isArray(items) ? (items as T[]) : []).filter((item) => typeof item?.text === 'string')

/** Older or hand-edited records can lack fields. Keep everything that is usable. */
function legacyId(session: unknown, position: number) {
  // Keep legacy records identifiable across rereads even if an upgraded
  // copy does not fit in local storage. This is a UI identifier only.
  const raw = JSON.stringify(session)
  let key = 0
  for (let i = 0; i < raw.length; i++) key = (Math.imul(31, key) + raw.charCodeAt(i)) | 0
  return 'legacy-' + position + '-' + (key >>> 0).toString(36)
}
export function repairSession(value: unknown, position = 0): Session | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const s = value as Partial<Session>
  return {
    ...s,
    id: text(s.id) || legacyId(s, position),
    title: text(s.title) || 'Untitled session',
    mode: modes.find((mode) => mode === s.mode) ?? 'Interview',
    started: number(s.started),
    duration: number(s.duration),
    lines: withText<Line>(s.lines).map((l) => ({
      ...l,
      at: number(l.at),
      speaker: l.speaker === 'You' ? 'You' : 'Them',
    })),
    replies: withText<Reply>(s.replies).map((r) => ({
      ...r,
      question: text(r.question),
      engine: text(r.engine),
    })),
    summary: text(s.summary) || undefined,
  }
}
export function loadHistory(): Session[] {
  const saved = readLocal<unknown>('history', [])
  return (Array.isArray(saved) ? saved : []).map(repairSession).filter((s) => s !== null)
}
export function loadDemo(): Session {
  const saved = readLocal<Partial<Session> | null>('demo', null)
  const intact = Array.isArray(saved?.lines) && Array.isArray(saved.replies)
  return (intact && repairSession({ ...saved, id: 'sample' })) || sample
}
export function loadProfile(): Profile {
  const p = readLocal<Partial<Profile>>('profile', {})
  return {
    name: text(p.name),
    role: text(p.role),
    background: text(p.background),
    instructions: text(p.instructions),
  }
}
export function profileText(p: Profile) {
  return (
    [
      ['Name', p.name],
      ['Role', p.role],
      ['Background', p.background],
      ['Instructions', p.instructions],
    ]
      .filter(([, t]) => t.trim())
      // Only the dedicated preferences field may introduce this heading.
      // Keep the original text intact in the editor and saved profile.
      .map(([k, t]) => k + ': ' + t.replace(/(?:\r\n|[\r\n\u2028\u2029])(?=Instructions:)/gi, ' '))
      .join('\n')
  )
}
export function download(s: Session) {
  const body =
    '# ' +
    s.title +
    (s.summary ? '\n\n## Session notes\n\n' + s.summary : '') +
    '\n\n## Transcript\n\n' +
    s.lines.map((l) => clock(l.at) + ' ' + l.speaker + ' — ' + l.text).join('\n\n') +
    '\n\n## Answers\n\n' +
    s.replies.map((r) => '### ' + r.question + '\n\n' + r.text + '\n\n' + r.engine).join('\n\n')
  const name = s.title.replace(/[^\p{L}\p{N}_ -]/gu, '').trim() + '.md'
  if (onMac) return post('export', { name, text: body })
  const url = URL.createObjectURL(new Blob([body], { type: 'text/markdown' }))
  const a = document.createElement('a')
  a.download = name
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function removeLocal(key: string) {
  try {
    localStorage.removeItem('thinkly.' + key)
  } catch {
    // Storage is unavailable, so there is nothing to remove.
  }
}
export const headers = { 'x-thinkly': '1' }
export async function streamReply(
  payload: Record<string, unknown>,
  signal: AbortSignal,
  onText: (s: string) => void,
) {
  const response = await fetch('/api/answer', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
  if (!response.ok || !response.body) throw new Error('The assistant is unavailable.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = '',
    output = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) throw new Error('The connection closed early.')
    const lines = (buffer + value).split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line) continue
      const event = JSON.parse(line)
      if (event.error) throw new Error(event.error)
      if (event.delta) onText((output += event.delta))
      if (event.done && output) return output
    }
  }
}
