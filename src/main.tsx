import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  History as HistoryIcon,
  BookOpen,
  Keyboard,
  Settings as SettingsIcon,
  Pencil,
  X,
  MonitorUp,
  PictureInPicture2,
  Plus,
  PanelRightOpen,
  Download,
  ScanText,
  Image,
  FileText,
  RotateCcw,
  Power,
  MessageSquarePlus,
} from 'lucide-react'
import { onMac, post, useGlassRegions, useMacCapture } from './mac'
import { Toolbar, Insights, Response, Composer } from './Glass'
import '@fontsource-variable/inter/index.css'
import './styles.css'
import './dialogs.css'
import { openSideWindow, closeSideWindow, type SideWindowMode } from './sideWindow'
import { useCapture } from './useCapture'
import {
  detectQuestion,
  isContinuation,
  isNoise,
  isQuestionFragment,
  joinSpeech,
  localAnswer,
} from './coach'
import { monitor } from './captions'
import { ownSession, recoverSessions, slot } from './recovery'
import {
  download,
  headers,
  loadDemo,
  loadHistory,
  loadProfile,
  modes,
  profileText,
  demoProfile,
  readLocal,
  removeLocal,
  writeLocal,
  formatLines,
  streamReply,
  local,
  type Provider,
  type Session,
  type Profile,
  type Reply,
  type Source,
  type Line,
  type Mode,
} from './data'
import { Start, Knowledge, Settings, History, Shortcuts, type Setup } from './Dialogs'
import { ModePicker, Modal, EnginePicker, Toggle } from './controls'
// The model may decide that an automatically detected line needs no reply.
const skipped = 'NO_ANSWER'
const checking = 'Checking sign-in…'
// Matches `version` in server/answers.mjs. An older server left running would
// answer lines that this page expects it to ignore.
const serverVersion = 2
// Pressing Ask without typing anything sends this instead of a question.
const latestPrompt = 'Answer their question'
const recapPrompt = 'Summarize the meeting'
const storageFull = 'Storage is full or unavailable. Export the session or delete old ones to keep a copy.'
// Keep + and #, so that C, C++ and C# are different questions.
const promptKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}+#]/gu, '')
const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}\p{N}+#]+/gu) ?? []

/** "What broke? And how did you fix it?" asks for two things. */
function questionsIn(text: string) {
  const latest = detectQuestion(text)
  if (!latest) return []
  const earlier = text
    .slice(-4000)
    .split(/\n+|(?<=[.!?])\s+|(?<=[。？！।])\s*/)
    .map(detectQuestion)
    .filter((q) => q !== null)
    .filter((q) => !promptKey(latest).includes(promptKey(q)))
  return [...new Set(earlier)].slice(-2).concat(latest)
}
/** Ask for both, unless the first was only the beginning of the second. */
function both(first: string, second: string) {
  if (!second) return first
  return !first || promptKey(second).startsWith(promptKey(first)) ? second : first + ' ' + second
}
/** Captions and speech recognition rarely agree on every word. */
function sameWording(a: string, b: string) {
  const [first, second] = [words(a), words(b)]
  const shared = first.filter((word) => second.includes(word)).length
  return (
    Math.abs(first.length - second.length) <= 2 && shared / Math.max(first.length, second.length) >= 0.6
  )
}
/** True when they dropped "How would you" and began a new sentence. */
function startsOver(first: string, second: string) {
  const opener = first
    .replace(/[\s.,:…—-]+$/u, '')
    .match(
      /(?:^|[.!?,]\s+)(?:(?:so|and|okay|well) )?(?:(?:how|what|why|where|when|who|which) ?)?(?:(?:can|could|would|will|should|do|did|does|have|are|is) ?)?(?:you|we|they)?$/i,
    )?.[0]
  return (
    /^(?:sorry\b|hold on\b|wait\b|actually,|let me (?:share|just|check|see)\b)/i.test(second) ||
    (!!opener &&
      !promptKey(second).startsWith(promptKey(opener)) &&
      /^(?:how|what|why|where|when|who|which)(?:['’]s| (?:is|are|was|were|do|does|did|would|will|can|could|should|have|has))\b/i.test(
        second,
      ))
  )
}
/** True when a line completes a question that already sounded finished. */
function carriesOn(text: string) {
  if (
    isNoise(text) ||
    /^(?:that|this) (?:one|question|might|can|should|usually|is|was|seems|sounds|makes|works)\b/i.test(
      text.trim(),
    )
  )
    return false
  return (
    isContinuation(text) ||
    (/^(?:that|which|who|whose|where) (?!is\b|was\b|would\b|will\b|sounds?\b|makes?\b|works?\b|i\b|we\b|you\b|they\b)\S+ \S+/i.test(
      text,
    ) &&
      !detectQuestion(text))
  )
}
const useInput = onMac ? useMacCapture : useCapture
document.documentElement.classList.toggle('native', onMac)

type Asked = { keys: string[]; text: string; at: number; caption: boolean; line: Line | null }
const nothing: Asked = { keys: [], text: '', at: -Infinity, caption: false, line: null }
type Dialog =
  | 'exports'
  | 'unsaved'
  | 'start'
  | 'knowledge'
  | 'history'
  | 'settings'
  | 'shortcuts'
  | 'add'
  | 'preview'
  | null
function App() {
  const [session, show] = useState(loadDemo)
  const [sessions, archive] = useState(loadHistory)
  // Reading an old session must not change how the next one is answered.
  const [mode, setMode] = useState<Mode>(() => {
    const saved = readLocal<unknown>('mode', session.mode)
    return modes.find((m) => m === saved) ?? 'Interview'
  })
  const [persist, saveHistory] = useState(() => readLocal('save', true))
  const [profile, setProfile] = useState(loadProfile)
  const [engine, chooseEngine] = useState(() => readLocal('engine', 'codex'))
  // Trust the chosen assistant until the sign-in check returns. The call may
  // already have started, and the server reports it if the sign-in is missing.
  const [providers, setProviders] = useState<Provider[]>(() =>
    engine === 'local'
      ? [local]
      : [
          {
            id: engine,
            name: engine === 'openai' ? 'OpenAI API' : 'ChatGPT',
            available: true,
            detail: checking,
          },
          local,
        ],
  )
  const provider = providers.find((p) => p.id === engine && p.available) ?? local
  const [native, setNative] = useState(false)
  const [language, setLanguage] = useState(() => readLocal('language', 'en-US'))
  const [source, sourceSet] = useState<Source | null>(null)
  const [auto, changeAuto] = useState(() => readLocal('auto', true))
  const [frames, setFrames] = useState(false)
  const [read, readSet] = useState(false)
  const [dialog, open] = useState<Dialog>(null)
  const [toast, notify] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Reply | null>(null)
  const [draft, edit] = useState('')
  const [index, jump] = useState(session.replies.length - 1)
  const [editing, rename] = useState(false)
  const [floating, setFloating] = useState<Window | null>(null)
  useGlassRegions()
  const [menu, menuOpen] = useState(false)
  useEffect(() => {
    if (!menu) rename(false)
  }, [menu])
  const [composer, compose] = useState(false)
  const [compact, setCompact] = useState(false)
  const [response, showResponse] = useState(true)
  const [opacity, setOpacity] = useState(() => readLocal('opacity', 60))
  const [reset, resetPlacement] = useState(0)
  const [preview, setPreview] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)
  const [playing, play] = useState(-1)
  const [hidden, hide] = useState(false)
  const chatStart = useRef(0)
  const doc = useRef(session)
  const req = useRef<AbortController | null>(null)
  const autoTimer = useRef<number>(0)
  // Detected questions that are about to be sent, and ones waiting for an answer
  // to finish.
  const due = useRef('')
  const queued = useRef('')
  // The latest question heard. It has no line if Ask was pressed mid-sentence.
  const last = useRef<Asked>(nothing)
  const running = useRef<{
    question: string
    auto: boolean
    quiet: boolean
    line?: Line
    result: Reply
  } | null>(null)
  const waiting = useRef<number>(0)
  const turn = useRef({ from: 0, timer: 0 })
  const issue = useRef({ text: '', at: -Infinity })
  // The last line, while the same speaker may still be finishing the thought.
  const fragment = useRef<{ line: Line; time: number; asked: boolean } | null>(null)
  const speech = useRef<(text: string, speaker: Line['speaker'], from?: 'caption' | 'keyboard') => boolean>(
    () => false,
  )
  const captionHistory = useRef(new Set<string>())
  // Sessions that did not fit in storage exist only here until some space is free.
  const unsaved = useRef<Session[]>([])
  const warned = useRef('')
  const outdated = useRef(false)
  const lasting = useRef('')
  const active = source !== null
  const demo = session.id === 'sample'
  const close = () => {
    open(null)
    setError('')
  }
  /** A notice that stays until it is dismissed or replaced. */
  const hold = (message: string) => {
    lasting.current = message
    notify(message)
  }
  const write = (key: string, value: unknown) => {
    try {
      writeLocal(key, value)
      return true
    } catch {
      return false
    }
  }
  const store = (key: string, value: unknown) => {
    const saved = write(key, value)
    if (!saved) notify('Storage is full or unavailable. This change was not saved.')
    return saved
  }
  // Another tab may have saved or deleted sessions since this one was opened.
  const discardOnce = useRef(false)
  const ownedCopies = useRef(new Map<string, string>())
  const editingSaved = useRef('')
  const pendingSaves = useRef(0)
  // All browser tabs share a single history array. Lock the read, merge and
  // commit together. The native overlay has one writer and a synchronous quit.
  function withHistory(task: () => void) {
    if (onMac || !navigator.locks) return task()
    pendingSaves.current++
    return navigator.locks
      .request('thinkly.history', task)
      .catch(() => hold('Could not update History. Keep this window open and export the session.'))
      .finally(() => {
        pendingSaves.current--
      })
  }
  function savedSessions() {
    const waiting = unsaved.current
    const saved = loadHistory()
    return [...waiting, ...saved.filter((s) => !waiting.some((t) => t.id === s.id))]
  }
  function changeHistory(change: (old: Session[]) => Session[]) {
    const next = change(savedSessions())
    archive(next)
    let saved = write('history', next)
    if (!saved) {
      // Only borrow space from *our* redundant recovery copies, never from
      // another tab's live call. Restore them when the retry still fails.
      const removed = new Map<string, unknown>()
      for (const key of ownedCopies.current.values()) {
        const copy = readLocal<unknown>(key, null)
        if (copy) {
          removed.set(key, copy)
          removeLocal(key)
        }
      }
      if (removed.size) {
        saved = write('history', next)
        if (!saved) for (const [key, copy] of removed) write(key, copy)
      }
    }
    if (saved) {
      for (const key of ownedCopies.current.values()) removeLocal(key)
      ownedCopies.current.clear()
      unsaved.current = []
    } else {
      const kept = new Map(loadHistory().map((s) => [s.id, JSON.stringify(s)]))
      unsaved.current = next.filter((s) => kept.get(s.id) !== JSON.stringify(s))
      hold(storageFull)
    }
    return saved
  }
  function deleteSession(id: string) {
    void withHistory(() => {
      // Persist the deletion even when it only frees part of the space
      // needed for a pending session. Never claim a failed deletion worked.
      const existing = loadHistory()
      if (
        existing.some((t) => t.id === id) &&
        !write(
          'history',
          existing.filter((t) => t.id !== id),
        )
      ) {
        hold('Could not delete this session. Storage is unavailable.')
        return
      }
      const key = ownedCopies.current.get(id)
      if (key) removeLocal(key)
      ownedCopies.current.delete(id)
      unsaved.current = unsaved.current.filter((t) => t.id !== id)
      if (unsaved.current.length) changeHistory((old) => old)
      else archive(savedSessions())
      if (doc.current.id === id) choose(loadDemo())
    })
  }
  function saveChanges(before: Session, next: Session) {
    // Only write the edited fields. Another tab may have added an answer
    // since this record was opened, even when its storage event is pending.
    void withHistory(() =>
      changeHistory((old) =>
        old.map((s) => {
          if (s.id !== next.id) return s
          const result = { ...s }
          if (before.title !== next.title) result.title = next.title
          if (before.mode !== next.mode) result.mode = next.mode
          if (before.lines !== next.lines) result.lines = next.lines
          if (before.replies !== next.replies) {
            const replies = s.replies.slice()
            before.replies.forEach((r, i) => {
              if (
                next.replies[i]?.saved !== r.saved &&
                replies[i]?.question === r.question &&
                replies[i]?.text === r.text
              )
                replies[i] = { ...replies[i], saved: next.replies[i].saved }
            })
            result.replies = replies.concat(next.replies.slice(before.replies.length))
          }
          return result
        }),
      ),
    )
  }
  function autosave() {
    const current = doc.current
    if (!current.lines.length && !current.replies.length) return
    if (write(slot(current.id), current) || warned.current === current.id) return
    warned.current = current.id
    hold(storageFull)
  }
  function replaceSession(next: Session) {
    doc.current = next
    show(doc.current)
  }
  function update(patch: Partial<Omit<Session, 'id'>>) {
    const before = doc.current
    replaceSession({ ...before, ...patch })
    if (editingSaved.current === before.id) saveChanges(before, doc.current)
  }
  const cap = useInput({
    language,
    onFinal: (text, speaker) => void speech.current(text, speaker),
    onError: (message) => {
      issue.current = { text: message, at: performance.now() }
      setError(message)
      notify(message)
    },
  })
  function refresh(background = false) {
    return fetch('/api/status', { headers })
      .then((r) => r.json())
      .then((data) => {
        setProviders([...data.providers, local])
        outdated.current = data.version !== serverVersion
        if (outdated.current)
          hold('An older Thinkly server is still running. Close it, then open Thinkly again.')
        setNative(data.native)
      })
      .catch(() => {
        setProviders((known) => known.filter((p) => p.detail !== checking))
        if (!background) notify('Server unavailable. Local coaching is active.')
      })
  }
  useEffect(() => void refresh(), [])
  useLayoutEffect(() => {
    if (active && persist) return ownSession(session.id)
  }, [active, persist, session.id])
  useEffect(
    () =>
      recoverSessions((lost, key) =>
        withHistory(() => {
          if (!readLocal(key, null)) return
          const saved = savedSessions().find((s) => s.id === lost.id)
          if (
            saved &&
            saved.duration >= lost.duration &&
            saved.lines.length >= lost.lines.length &&
            saved.replies.length >= lost.replies.length
          ) {
            removeLocal(key)
            return
          }
          ownedCopies.current.set(lost.id, key)
          if (changeHistory((old) => [lost, ...old.filter((s) => s.id !== lost.id)]))
            hold(
              'Your last session was interrupted. It is saved in History. Press Start to keep listening.',
            )
        }),
      ),
    [],
  )
  // One slow sign-in check must not decide the whole call. Keep looking for the
  // chosen assistant for as long as something else is standing in for it.
  const downgraded = engine !== 'local' && provider.id !== engine
  const chosen = providers.find((p) => p.id === engine)
  const chosenName = chosen?.name ?? (engine === 'openai' ? 'OpenAI API' : 'ChatGPT')
  useEffect(() => {
    if (!downgraded) return
    let timer = 0
    let done = false
    const retry = () => {
      timer = window.setTimeout(() => refresh(true).then(() => !done && retry()), 6000)
    }
    retry()
    return () => {
      done = true
      clearTimeout(timer)
    }
  }, [downgraded])
  const wasDowngraded = useRef(false)
  useEffect(() => {
    if (active && wasDowngraded.current && provider.id === engine && engine !== 'local')
      notify(
        provider.name + ' is connected.' + (frames && cap.hasScreen ? ' Screen images are included.' : ''),
      )
    wasDowngraded.current = downgraded
  }, [downgraded])
  useEffect(() => {
    if (toast && toast !== lasting.current) {
      const t = setTimeout(() => notify(''), 5000)
      return () => clearTimeout(t)
    }
  }, [toast])
  useEffect(() => {
    store('auto', auto)
    if (!auto) {
      dismiss()
      queued.current = ''
      clearTimeout(waiting.current)
      clearTimeout(turn.current.timer)
    }
  }, [auto])
  // Another tab saved or deleted a session.
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key !== 'thinkly.history') return
      const syncHistory = () => {
        if (unsaved.current.length) changeHistory((old) => old)
        const records = savedSessions()
        archive(records)
        const current = records.find((s) => s.id === editingSaved.current)
        if (current && current.id === doc.current.id) replaceSession(current)
      }
      if (unsaved.current.length || pendingSaves.current) void withHistory(syncHistory)
      else syncHistory()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  })
  useEffect(() => {
    if (demo && persist) store('demo', session)
  }, [session])
  useEffect(() => {
    if (active && persist) autosave()
    if (active && !persist) removeLocal(slot(session.id))
  }, [active, persist, session.lines, session.replies])
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      const duration = Math.floor((Date.now() - doc.current.started) / 1000)
      update({ duration })
      if (persist && duration % 5 === 0) autosave()
    }, 1000)
    return () => clearInterval(timer)
  }, [active, persist])
  // Ask before a reload or a closed tab ends the call.
  useEffect(() => {
    if (onMac) return
    const warn = (e: BeforeUnloadEvent) => {
      if (active || pendingSaves.current || unsaved.current.length) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active])
  useEffect(() => {
    if (source && source !== 'manual' && !cap.active && !cap.starting) end(true)
  }, [source, cap.active, cap.starting])
  useEffect(() => {
    if (read && native && cap.hasScreen && !cap.paused)
      return monitor(
        cap.getFrame,
        (q) => void speech.current(q, 'Them', 'caption'),
        () => {
          readSet(false)
          notify('Visible text could not be read. Caption reading is off.')
        },
        captionHistory.current,
        profile.name,
      )
  }, [read, native, cap.hasScreen, cap.paused, cap.getFrame, profile.name])
  useLayoutEffect(() => {
    if (!cap.paused && active) return
    queued.current = ''
    dismiss()
    clearTimeout(waiting.current)
    clearTimeout(turn.current.timer)
    turn.current.from = doc.current.lines.length
    last.current = nothing
    fragment.current = null
  }, [cap.paused, active])
  // The words being recognized right now, and the last ones that never became a line.
  const heard = useRef('')
  const dropped = useRef({ text: '', at: -Infinity })
  useLayoutEffect(() => {
    const now = performance.now()
    if (!cap.interim && heard.current && !cap.paused) dropped.current = { text: heard.current, at: now }
    heard.current = cap.interim
    // Speech recognition delivers a pause as a finished line, and the next line
    // only once it is complete. Someone who carries on in time is given as long
    // as the rest of the sentence takes.
    const open = fragment.current
    if (!open) return
    if (cap.interim && now - open.time <= 3000) open.time = Infinity
    else if (!cap.interim && open.time === Infinity) open.time = now
  }, [cap.interim])
  function dismiss() {
    clearTimeout(autoTimer.current)
    due.current = ''
  }
  function stop() {
    dismiss()
    req.current?.abort()
    req.current = null
    running.current = null
    queued.current = ''
    setPending(null)
  }
  function cancel() {
    // Let the interviewer repeat a question that was not answered.
    if (running.current) release(running.current.question)
    stop()
  }
  function release(question: string) {
    const key = promptKey(question)
    if (last.current.keys.every((k) => key.includes(k))) last.current = nothing
  }
  // Keep what was already written when the conversation moves on.
  function keepPartial() {
    const { result } = running.current ?? {}
    if (!result || result.text.trim().split(/\s+/).length < 8) return false
    const replies = [...doc.current.replies, { ...result, cut: true }]
    update({ replies })
    jump(replies.length - 1)
    return true
  }
  function select(id: string) {
    chooseEngine(id)
    store('engine', id)
  }
  // `automatic` questions come from live speech. A `quiet` one was not recognized
  // as a question: the model checks it, and nothing shows unless it has a reply.
  async function ask(question: string, forceScreen = false, automatic = false, quiet = false) {
    question = question.trim().slice(0, 6000)
    const now = running.current
    if (!question || (quiet && (now || provider.id === 'local' || outdated.current))) return
    if (!automatic) {
      // This already covers what was about to be asked for them.
      const covered = (waiting: string) =>
        question === latestPrompt || promptKey(question) === promptKey(waiting)
      if (covered(due.current)) dismiss()
      if (covered(queued.current)) queued.current = ''
    }
    if (now && !now.quiet && !forceScreen) {
      const before = promptKey(now.question)
      const next = promptKey(question)
      const answering =
        question === latestPrompt
          ? (now.auto || before === next) && !saidMore()
          : before === next || (automatic && next.length > 10 && before.includes(next))
      if (answering) {
        if (!automatic) showResponse(true)
        return
      }
      // Finish what the user is already reading out or asked for. Only a longer
      // version of the same question replaces it.
      const longer = next.startsWith(before) || (now.question === latestPrompt && !now.result.text)
      if (automatic && !longer) {
        if (!now.auto || now.result.text) {
          queued.current = both(queued.current, question)
          return
        }
        // Two questions in a row: answer both.
        question = now.question + ' ' + question
      }
    }
    const image = (forceScreen || frames) && provider.id !== 'local' ? cap.getFrame() : undefined
    if (!quiet) showResponse(true)
    if (forceScreen && !image) {
      notify(
        cap.hasScreen && provider.id !== 'local'
          ? 'No current screen image. Resume sharing or bring the shared window into view.'
          : 'Share a screen and choose a connected vision model first.',
      )
      return
    }
    if (!quiet && frames && cap.hasScreen && !cap.paused && provider.id !== 'local' && !image)
      notify('No current screen image. Answering from text only.')
    // Something the user asks for goes first. Their question still gets its answer.
    if (!automatic && now && !now.quiet && !keepPartial() && now.auto) {
      if (question !== latestPrompt && !promptKey(question).includes(promptKey(now.question)))
        queued.current = both(now.question, queued.current)
    }
    req.current?.abort()
    const curr = doc.current
    const transcript =
      formatLines(curr.lines) +
      (heard.current ? `\n${source === 'mic' ? 'You' : 'Them'}: ${heard.current}` : '')
    const room = question === recapPrompt ? 120000 : 24500
    const partial = provider.id !== 'local' && transcript.length > room
    if (partial && question === recapPrompt)
      notify('This recap covers only the latest part of the meeting.')
    const ctrl = new AbortController()
    req.current = ctrl
    const start = performance.now()
    const payload = {
      question,
      provider: provider.id,
      image,
      automatic: quiet ? 'check' : automatic || undefined,
      mode: curr.mode,
      profile: curr.id === 'sample' ? demoProfile : profileText(profile),
      transcript: partial
        ? '[Earlier conversation omitted]\n' + transcript.slice(100 - room).replace(/^.*\n/, '')
        : transcript,
      history: curr.replies
        .slice(chatStart.current)
        .slice(-6)
        .map(
          (r) =>
            'Question: ' +
            r.question +
            '\nAnswer: ' +
            // Local tips are not something the user would have said.
            (provider.id !== 'local' && r.engine === local.name ? '(no answer was given)' : r.text),
        )
        .join('\n')
        .slice(-7500),
    }
    const result: Reply = { question, text: '', engine: provider.name }
    running.current = { question, auto: automatic, quiet, line: curr.lines.at(-1), result }
    if (!quiet) setPending({ ...result })
    // Wait for the first words, then give a streaming answer time to finish.
    const limit = new AbortController()
    let deadline = window.setTimeout(() => limit.abort(), 18000)
    try {
      if (provider.id === 'local') {
        result.text = localAnswer({ ...payload, hasImage: false })
        if (downgraded) result.warning = chosenName + ' is not connected.'
      } else
        result.text = await streamReply(payload, AbortSignal.any([ctrl.signal, limit.signal]), (text) => {
          if (ctrl.signal.aborted) return
          if (!result.text) {
            clearTimeout(deadline)
            deadline = window.setTimeout(() => limit.abort(), 15000)
          }
          result.text = text
          // Hold back until this is clearly an answer and not the skip marker.
          if (automatic && skipped.startsWith(text.trim())) return
          if (quiet) {
            running.current!.quiet = quiet = false
            showResponse(true)
          }
          setPending({ ...result })
        })
      if (automatic && result.text.trim() === skipped) result.text = ''
    } catch (e) {
      if (ctrl.signal.aborted) return
      if (quiet) return settle()
      release(question)
      if (result.text.trim().split(/\s+/).length >= 8) result.cut = true
      else {
        result.warning = limit.signal.aborted ? 'Time limit reached.' : (e as Error).message
        result.engine = local.name
        result.text = localAnswer({ ...payload, transcript, hasImage: !!image })
      }
    } finally {
      clearTimeout(deadline)
    }
    if (ctrl.signal.aborted || doc.current.id !== curr.id) return
    if (!result.text) return settle()
    result.seconds = ((performance.now() - start) / 1000).toFixed(1)
    const replies = [...doc.current.replies, result]
    update({ replies })
    jump(replies.length - 1)
    settle()
  }
  function settle() {
    setPending(null)
    req.current = null
    running.current = null
    const next = queued.current
    queued.current = ''
    if (next) void latestAsk.current(next, false, true)
  }
  /** False while nothing new was said since the running request was sent. */
  function saidMore() {
    return running.current?.line !== doc.current.lines.at(-1) || !!heard.current.trim()
  }
  const latestAsk = useRef(ask)
  useLayoutEffect(() => {
    latestAsk.current = ask
    speech.current = (text, speaker, from) => {
      if (!active || (cap.paused && from !== 'keyboard') || !text.trim()) return false
      const caption = from === 'caption'
      const current = doc.current
      const now = performance.now()
      const prev = from ? null : fragment.current
      const join =
        prev &&
        current.lines.includes(prev.line) &&
        prev.line.speaker === speaker &&
        now - prev.time <= 3000 &&
        (prev.asked ? carriesOn(text) : !startsOver(prev.line.text, text))
      if (join) {
        const first = prev.asked ? prev.line.text.replace(/[?.!？]+$/u, '') : prev.line.text
        text = joinSpeech(first, text)
        if (first + '?' === prev.line.text && !/[?.!？]$/u.test(text)) text += '?'
      }
      if (!from) heard.current = ''
      if (!caption) fragment.current = null
      const questions = questionsIn(text)
      const keys = questions.map(promptKey)
      const known = last.current
      const recent = now - known.at < 18000
      if (caption && keys.length) {
        // The meeting may show words that were already heard, or this very answer.
        const shown = [current.replies.at(-1), pending].map((r) => promptKey(r?.text ?? ''))
        if (recent) shown.push(...known.keys)
        const key = promptKey(text)
        if (key.length > 10 && shown.some((s) => s.includes(key))) return true
      }
      const echo =
        !!keys.length &&
        known.caption !== caption &&
        now - known.at < 6000 &&
        sameWording(known.text, questions.join(' '))
      if (echo && caption) return true
      const unasked = recent ? questions.filter((_, i) => !known.keys.includes(keys[i])) : questions
      const repeated = !!keys.length && !unasked.length
      const more = keys.reduce((rest, key) => rest.replace(key, ''), promptKey(text))
      if (repeated && !more && known.line && from !== 'keyboard' && !(join && prev.asked)) {
        if (join) update({ lines: current.lines.filter((l) => l !== prev.line) })
        return true
      }
      const line = { text, speaker, at: join ? prev.line.at : current.duration }
      const unfinished = isQuestionFragment(text)
      const question = questions.length > 0
      if (!caption && (question || unfinished))
        fragment.current = { line, time: now, asked: question && !unfinished }
      const replaced = join ? prev.line : echo ? known.line : null
      const lines = replaced
        ? current.lines.map((l) => (l === replaced ? line : l))
        : [...current.lines, line]
      update({ lines })
      // Repeating a question with a new condition asks for a new answer.
      const next = echo
        ? ''
        : unasked.length
          ? unasked.join(' ')
          : repeated && more.length > 20 && !unfinished
            ? text
            : ''
      if (echo) last.current = { ...known, keys: [...known.keys, ...keys], caption, line }
      else if (unasked.length) last.current = { keys, text: questions.join(' '), at: now, caption, line }
      else if (repeated) last.current = { ...known, line }
      // No pattern covers every way to ask. Once the other person stops
      // talking, let the model check a turn that did not look like a question.
      clearTimeout(turn.current.timer)
      if (question || caption || speaker !== 'Them') turn.current.from = lines.length
      else if (auto && active && source === 'tab' && current.mode !== 'Meeting') {
        const check = () => {
          // Half a question is judged together with the next line, or by the
          // timer below if nothing more comes.
          if (fragment.current && !fragment.current.asked) return
          if (heard.current) turn.current.timer = window.setTimeout(check, 400)
          else {
            const said = doc.current.lines.slice(turn.current.from).map((l) => l.text)
            turn.current.from = doc.current.lines.length
            const latest = said.join(' ').slice(-600)
            if (!isNoise(latest)) void latestAsk.current(latest, false, true, true)
          }
        }
        turn.current.timer = window.setTimeout(check, 1300)
      }
      // "What systems have you had to" may simply be how they ended it. Answer
      // once it is clear that nothing more is coming.
      clearTimeout(waiting.current)
      const open = fragment.current
      if (
        auto &&
        open &&
        !question &&
        text.split(/\s+/).length >= 5 &&
        (speaker === 'Them' || source === 'mic')
      ) {
        const check = () => {
          if (fragment.current !== open) return
          if (performance.now() - open.time < 3000) waiting.current = window.setTimeout(check, 400)
          else {
            fragment.current = null
            clearTimeout(turn.current.timer)
            turn.current.from = doc.current.lines.length
            void latestAsk.current(text, false, true)
          }
        }
        waiting.current = window.setTimeout(check, 3000)
      }
      if (auto && next && (speaker === 'Them' || source === 'mic')) {
        clearTimeout(autoTimer.current)
        // A slide can list several questions. Only the newest is being asked.
        due.current = caption && known.caption ? next : both(due.current, next)
        // The recognizer already waited out the pause. Only gather lines that
        // arrive together.
        autoTimer.current = window.setTimeout(
          () => {
            const question = due.current
            due.current = ''
            void latestAsk.current(question, false, true)
          },
          onMac ? 50 : 150,
        )
      }
      return true
    }
  })
  const start = async (setup: Setup) => {
    setError('')
    issue.current = { text: '', at: -Infinity }
    dropped.current = { text: '', at: -Infinity }
    play(-1)
    setLanguage(setup.language)
    store('language', setup.language)
    if (setup.source !== 'manual') {
      // Both browser APIs require the original click, before the picker resolves.
      const ready = cap.start(setup.source, setup.language)
      if (!onMac && setup.float && setup.source === 'tab') void pip()
      if (!(await ready)) {
        closeSideWindow()
        return
      }
    }
    showResponse(!compact || (!onMac && setup.source === 'tab' && setup.float))
    hide(false)
    compose(false)
    notify('')
    chatStart.current = 0
    keepPartial()
    editingSaved.current = ''
    stop()
    const title = setup.title.trim() || 'New ' + mode.toLowerCase()
    last.current = nothing
    fragment.current = null
    turn.current.from = 0
    captionHistory.current = new Set()
    replaceSession({
      id: crypto.randomUUID(),
      title,
      mode,
      started: Date.now(),
      lines: [],
      replies: [],
      duration: 0,
    })
    jump(-1)
    edit('')
    readSet(setup.captions)
    setFrames(setup.frames && ['tab', 'screen'].includes(setup.source))
    sourceSet(setup.source)
    close()
  }
  function end(unexpected = false) {
    // Capture can stop in the middle of a sentence.
    const cutOff = unexpected && performance.now() - dropped.current.at < 1000 ? dropped.current.text : ''
    const unheard = (cap.interim || cutOff).trim()
    if (unheard && active)
      update({
        lines: [
          ...doc.current.lines,
          { text: unheard, speaker: source === 'mic' ? 'You' : 'Them', at: doc.current.duration },
        ],
      })
    cap.stop()
    if (unexpected) {
      // The call may still be going, so let a running answer finish.
      dismiss()
      showResponse(true)
    } else {
      keepPartial()
      stop()
      closeSideWindow()
      compose(false)
      showResponse(!compact)
    }
    readSet(false)
    setFrames(false)
    sourceSet(null)
    hide(false)
    if (dialog === 'preview') close()
    const current = doc.current
    if (current.lines.length) {
      const summary = localAnswer({
        question: recapPrompt,
        profile: '',
        mode: current.mode,
        transcript: formatLines(current.lines),
        history: '',
        hasImage: false,
      })
      update({ summary })
    }
    const finished = doc.current
    const recent = performance.now() - issue.current.at < 3000 ? issue.current.text : ''
    const reason = recent.replace(/\s*Screen sharing is still on\./i, '').trim() || 'Sharing stopped.'
    const report = (status: string) => {
      if (doc.current.id !== finished.id) return
      if (unexpected)
        hold(reason + ' Thinkly is no longer listening. Press Start to share again. ' + status)
      else if (status === storageFull) hold(status)
      else notify(status)
    }
    if (!persist) return report('Session ended. Export to keep a copy.')
    autosave()
    editingSaved.current = finished.id
    void withHistory(() => {
      ownedCopies.current.set(finished.id, slot(finished.id))
      const saved = changeHistory((old) => [finished, ...old.filter((s) => s.id !== finished.id)])
      report(saved ? 'Session saved in History.' : storageFull)
    })
  }
  // Both the overlay and native Cmd-Q / Dock routes must wait for a save.
  // The native delegate confirms a failed save even if the web view is stuck.
  function prepareQuit() {
    if (discardOnce.current) {
      discardOnce.current = false
      return true
    }
    if (active) end()
    if (unsaved.current.length) return changeHistory((old) => old)
    return true
  }
  useLayoutEffect(() => {
    if (!onMac) return
    const host = window as Window & { thinklyPrepareQuit?: () => boolean }
    host.thinklyPrepareQuit = prepareQuit
    return () => {
      delete host.thinklyPrepareQuit
    }
  })
  function requestQuit() {
    menuOpen(false)
    if (prepareQuit()) {
      close()
      post('quit')
    } else open('unsaved')
  }
  function choose(s: Session, idx = s.replies.length - 1) {
    stop()
    chatStart.current = 0
    hide(false)
    compose(false)
    showResponse(true)
    play(-1)
    editingSaved.current = s.id === 'sample' ? '' : s.id
    replaceSession(s)
    jump(idx)
    edit('')
    close()
  }
  function fresh() {
    stop()
    chatStart.current = doc.current.replies.length
    jump(-1)
    showResponse(true)
    edit('')
    focusAsk()
  }
  async function pip(mode: SideWindowMode = 'floating') {
    menuOpen(false)
    if (onMac) return
    if (floating) {
      closeSideWindow()
      hide(false)
      return
    }
    try {
      const win = await openSideWindow(mode)
      if (win.closed) return
      win.addEventListener(
        'pagehide',
        () => setFloating((previous) => (previous === win ? null : previous)),
        { once: true },
      )
      showResponse(true)
      setFloating(win)
    } catch (error) {
      if ((error as Error).name !== 'AbortError')
        notify('Allow pop-ups or use desktop Chrome for floating answers.')
    }
  }
  function focusAsk() {
    menuOpen(false)
    hide(false)
    showResponse(true)
    compose(true)
    const root = floating?.document ?? document
    requestAnimationFrame(() => root.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus())
  }
  function submit(q: string, screen = false) {
    compose(false)
    menuOpen(false)
    hide(false)
    if (!screen) edit('')
    void ask(q, screen)
  }
  function askNow() {
    if (draft.trim()) return submit(draft)
    // Speech still being recognized is the newest thing they said.
    const speaking = questionsIn(heard.current)
    const said = heard.current ? '' : (doc.current.lines.at(-1)?.text ?? '')
    const question = due.current || speaking.concat(questionsIn(said)).join(' ') || latestPrompt
    const now = running.current
    if (now && !now.quiet && !saidMore()) {
      // Pressing again must not throw away the answer that is on its way.
      const asked = [now, ...doc.current.replies].some((r) =>
        promptKey(r.question).includes(promptKey(question)),
      )
      if (!now.auto && !asked && question !== latestPrompt) queued.current = question
      compose(false)
      menuOpen(false)
      hide(false)
      showResponse(true)
      return
    }
    if (speaking.length && !due.current)
      last.current = { ...nothing, keys: speaking.map(promptKey), text: question, at: performance.now() }
    submit(question)
  }
  function toggle() {
    menuOpen(false)
    compose(false)
    // Answers that were floating come back to visible panels.
    if (floating) closeSideWindow()
    hide(!floating && !hidden)
    if (!compact || floating) showResponse(true)
  }
  // A dragged toolbar can sit at either edge of the display. Keep the menu
  // inside the available space, even after screen controls are added.
  useLayoutEffect(() => {
    const popup = menuRef.current
    if (!popup || !menu) return
    const dock = popup.parentElement!
    function fit() {
      const rect = dock.getBoundingClientRect()
      const above = rect.top - 16
      const below = innerHeight - rect.bottom - 16
      const flip = below < popup!.scrollHeight && above > below
      Object.assign(popup!.style, {
        top: flip ? 'auto' : 'calc(100% + 8px)',
        bottom: flip ? 'calc(100% + 8px)' : 'auto',
        maxHeight: Math.max(100, flip ? above : below) + 'px',
      })
    }
    fit()
    const observer = new MutationObserver(fit)
    observer.observe(dock, { attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [menu, active, cap.hasScreen, compact])
  useEffect(() => {
    if (!menu) return
    function outside(e: PointerEvent) {
      const target = e.target as HTMLElement
      if (!menuRef.current?.contains(target) && !target.closest('.more')) menuOpen(false)
    }
    const loseFocus = () => menuOpen(false)
    document.addEventListener('pointerdown', outside)
    if (onMac) window.addEventListener('blur', loseFocus)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('blur', loseFocus)
    }
  }, [menu])
  useEffect(() => {
    if (dialog !== 'preview') {
      setPreview('')
      return
    }
    const draw = () => setPreview(cap.getFrame() || '')
    draw()
    const timer = setInterval(draw, 500)
    return () => clearInterval(timer)
  }, [dialog, cap.getFrame])
  useEffect(() => {
    if (playing < 0 || !demo) return
    if (!window.speechSynthesis) {
      play(-1)
      notify('Speech playback is unavailable.')
      return
    }
    const speaker = new SpeechSynthesisUtterance(session.lines[playing].text)
    speaker.lang = 'en-US'
    speaker.pitch = session.lines[playing].speaker === 'You' ? 1.1 : 0.92
    let alive = true
    speaker.onend = () => {
      if (alive) play(playing + 1 < session.lines.length ? playing + 1 : -1)
    }
    speaker.onerror = () => {
      if (alive) play(-1)
    }
    speechSynthesis.speak(speaker)
    return () => {
      alive = false
      speechSynthesis.cancel()
    }
  }, [playing, session.lines, demo])
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      const cmd = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      // Reloading the page would end the call.
      if (cmd && key === 'r' && active) e.preventDefault()
      // A dialog in the Thinkly tab does not cover the floating window.
      const side = !!floating && e.view === floating
      if (e.isComposing || (dialog && (!side || dialog === 'start'))) return
      if (e.key === 'Escape') {
        if (menu) menuOpen(false)
        else if (composer) compose(false)
        else cancel()
        return
      }
      let action: (() => void) | undefined
      if (cmd && e.code === 'Backslash') action = toggle
      else if (cmd && key === 'r' && !e.shiftKey) action = fresh
      else if (cmd && key === 'enter')
        action = e.shiftKey ? () => submit('Analyze my screen', true) : askNow
      else if (cmd && key === 'k') action = focusAsk
      else if (cmd && e.shiftKey && key === 'p') action = cap.paused ? cap.resume : cap.pause
      else if (!onMac && cmd && e.shiftKey && key === 'o') action = () => void pip()
      if (action) {
        e.preventDefault()
        // Holding a shortcut must not flip it back and forth.
        if (!e.repeat) action()
      } else if (e.key === '?' && !side && !['TEXTAREA', 'INPUT'].includes((e.target as Element)?.tagName))
        opener('shortcuts')
    }
    function macKey(e: Event) {
      // These keys work across apps. Only a form the user is filling in blocks them.
      if (dialog && ['start', 'knowledge', 'add', 'unsaved', 'exports'].includes(dialog)) return
      if (dialog) close()
      const action = (e as CustomEvent).detail
      if (action === 'ask') askNow()
      if (action === 'toggle') toggle()
    }
    window.addEventListener('thinkly-key', macKey)
    window.addEventListener('keydown', handle)
    floating?.addEventListener('keydown', handle)
    return () => {
      window.removeEventListener('thinkly-key', macKey)
      window.removeEventListener('keydown', handle)
      floating?.removeEventListener('keydown', handle)
    }
  })
  // Only the window in front may write to the clipboard.
  const copy = (s: string, win: Window = floating?.document.hasFocus() ? floating : window) =>
    win.navigator.clipboard.writeText(s).then(
      () => {
        notify('Copied to clipboard.')
        return true
      },
      () => {
        notify('Clipboard blocked by the browser.')
        return false
      },
    )
  function bookmark() {
    const replies = session.replies.map((r, i) => (i === index ? { ...r, saved: !r.saved } : r))
    update({ replies })
    notify(replies[index].saved ? 'Answer bookmarked.' : 'Bookmark removed.')
  }
  const opener = (d: Dialog) => {
    menuOpen(false)
    if (floating && d === 'start') closeSideWindow()
    if (d === 'start' && downgraded) void refresh(true)
    setError('')
    open(d)
  }
  const canSee = cap.hasScreen && !cap.paused && provider.id !== 'local'
  const audioIssue =
    source === 'tab' && !cap.hasAudio
      ? 'No audio. ' +
        (cap.audioWarning?.replace(/^No shared audio\.\s*/i, '') ||
          (onMac ? 'Share the meeting window with audio.' : 'Share the tab again with tab audio on.'))
      : cap.audioWarning
  const setupHint = chosen && !chosen.available ? ' (' + chosen.detail + ')' : ''
  const disconnected = downgraded ? chosenName + ' is not connected' + setupHint + '. ' : ''
  const offline =
    active && disconnected
      ? disconnected +
        (provider.id === 'local'
          ? 'Showing basic local tips. Reconnecting…'
          : 'Using ' + provider.name + '. Reconnecting…')
      : ''
  const warning = (audioIssue || offline) && (
    <>
      {offline && <span>{offline} </span>}
      {audioIssue && <span>{audioIssue}</span>}
      {audioIssue && native && cap.hasScreen && !cap.paused && (
        <button className="captionRecovery" onClick={() => readSet(!read)}>
          {read ? 'Stop reading captions' : 'Read visible Zoom captions'}
        </button>
      )}
    </>
  )
  const panel = (
    <>
      {response && (
        <Response
          {...{
            session,
            index,
            jump,
            pending,
            stop: cancel,
            copy,
            bookmark,
            fresh,
            ask,
            reset,
            active,
            end: () => end(),
            auto,
            changeAuto,
            canSee,
          }}
          compose={
            composer && (
              <Composer
                {...{ draft, edit, canSee }}
                submit={(q, screen) => (q === latestPrompt ? askNow() : submit(q, screen))}
                close={() => compose(false)}
              />
            )
          }
          warning={warning}
          compact={compact}
          interim={cap.interim}
          hasAudio={cap.hasAudio}
          floating={!!floating}
          pip={() => pip()}
          focus={focusAsk}
          paused={cap.paused}
          pause={cap.active ? (cap.paused ? cap.resume : cap.pause) : undefined}
          close={() => {
            compose(false)
            showResponse(false)
          }}
        />
      )}
    </>
  )
  const toastView = toast && (
    <div className={'toast' + (composer ? ' composing' : '')} role="status">
      {toast}
      {toast.includes(storageFull) && !floating && (
        <>
          <button
            onClick={() => {
              if (unsaved.current.length > 1) opener('exports')
              else download(unsaved.current[0] ?? doc.current)
            }}
          >
            Export
          </button>
          <button onClick={() => opener('history')}>History</button>
        </>
      )}
      <button aria-label="Dismiss" onClick={() => notify('')}>
        <X />
      </button>
    </div>
  )
  return (
    <>
      <main
        className={'desktop' + (hidden ? ' collapsed' : '') + (compact ? ' compact' : '')}
        style={{ '--tint-level': opacity / 100 } as React.CSSProperties}
      >
        <h1 className="sr">{session.title}</h1>
        <Toolbar
          {...{ session, hidden, reset, source, active, toggle }}
          end={() => end()}
          start={() => opener('start')}
          paused={cap.paused}
          pause={cap.paused ? cap.resume : cap.pause}
          listening={cap.hasAudio}
          playing={playing >= 0}
          play={() => {
            hide(false)
            if (compact && !floating) showResponse(false)
            play(playing >= 0 ? -1 : 0)
          }}
          level={cap.level}
          ask={focusAsk}
          menu={() => menuOpen(!menu)}
          open={menu}
          detached={!!floating}
          back={() => pip()}
        >
          {menu && (
            <div
              ref={menuRef}
              className="settingsMenu"
              data-glass=""
              onClick={(e) => {
                const el = e.target as HTMLElement
                if (el.closest('button') && !el.closest('.pop,.switch,.rename')) menuOpen(false)
              }}
            >
              {editing ? (
                <input
                  autoFocus
                  aria-label="Session title"
                  maxLength={80}
                  defaultValue={session.title}
                  onBlur={(e) => {
                    update({ title: e.target.value.trim() || session.title })
                    rename(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') {
                      e.currentTarget.value = session.title
                      e.currentTarget.blur()
                      e.stopPropagation()
                    }
                  }}
                />
              ) : (
                <button title="Rename session" className="rename" onClick={() => rename(true)}>
                  <Pencil />
                  {session.title}
                </button>
              )}
              <div className="pickers">
                <ModePicker
                  mode={session.mode}
                  change={(mode) => {
                    update({ mode })
                    setMode(mode)
                    store('mode', mode)
                  }}
                />
                <EnginePicker
                  provider={provider}
                  items={providers}
                  select={select}
                  settings={() => opener('settings')}
                />
              </div>
              {session.mode === 'Interview' &&
                provider.id === 'codex' &&
                provider.detail.includes('Astra') && (
                  <div className="modelHint">{provider.detail.replace('Interview · ', '')}</div>
                )}
              <Toggle label="Auto-answer" on={auto} change={changeAuto} />
              <Toggle
                label="Compact view"
                on={compact}
                change={(value) => {
                  resetPlacement((v) => v + 1)
                  setCompact(value)
                  hide(false)
                  compose(false)
                  showResponse(!value || !!floating)
                  menuOpen(false)
                }}
              />
              {cap.hasScreen && (
                <>
                  {provider.id !== 'local' && (
                    <Toggle label="Attach screen image" on={frames} change={setFrames} />
                  )}
                  {native && <Toggle label="Read visible questions" on={read} change={readSet} />}
                  <button onClick={() => opener('preview')}>
                    <Image />
                    View shared screen
                  </button>
                  {canSee && (
                    <button onClick={() => submit('Analyze my screen', true)}>
                      <ScanText />
                      Read screen
                    </button>
                  )}
                </>
              )}
              <label className="opacity">
                Glass opacity
                <input
                  aria-label="Glass opacity"
                  type="range"
                  min={24}
                  max={90}
                  value={opacity}
                  onChange={(e) => {
                    setOpacity(+e.target.value)
                    store('opacity', +e.target.value)
                  }}
                />
              </label>
              <hr />
              <button onClick={fresh}>
                <MessageSquarePlus />
                New chat<kbd>⌘ R</kbd>
              </button>
              <button
                onClick={() => {
                  hide(false)
                  void ask(recapPrompt)
                }}
              >
                <FileText />
                Recap
              </button>
              {active && (
                <button onClick={() => opener('add')}>
                  <Plus />
                  Add a line
                </button>
              )}
              <button onClick={() => opener('history')}>
                <HistoryIcon />
                History
              </button>
              <button title="Your profile" onClick={() => opener('knowledge')}>
                <BookOpen />
                Knowledge
              </button>
              <button onClick={() => download(session)}>
                <Download />
                Export
              </button>
              <hr />
              {!onMac && !floating && (
                <>
                  <button title="Open floating window" onClick={() => pip()}>
                    <PictureInPicture2 />
                    Float over call
                  </button>
                  <button onClick={() => pip('right')}>
                    <PanelRightOpen />
                    Open on right edge
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  resetPlacement((v) => v + 1)
                  setCompact(false)
                  hide(false)
                  showResponse(true)
                }}
              >
                <RotateCcw />
                Reset layout
              </button>
              <button onClick={() => opener('shortcuts')}>
                <Keyboard />
                Keyboard shortcuts
              </button>
              <button onClick={() => opener('settings')}>
                <SettingsIcon />
                Settings
              </button>
              {onMac && (
                <button
                  onClick={() => {
                    menuOpen(false)
                    post('display')
                  }}
                >
                  <MonitorUp />
                  Move to next display
                </button>
              )}
              {onMac && (
                <button onClick={requestQuit}>
                  <Power />
                  Quit Thinkly
                </button>
              )}
            </div>
          )}
        </Toolbar>
        {(!compact || !response || floating) && (
          <Insights
            key={session.id + compact}
            compact={compact}
            {...{ session, active, reset, copy, ask, playing, warning, canSee }}
            paused={cap.paused}
            hasAudio={cap.hasAudio}
            interim={cap.interim}
            focus={focusAsk}
            add={() => opener('add')}
          />
        )}
        {floating
          ? createPortal(
              dialog === 'start' ? (
                <div className="waiting">
                  <b>Choose your meeting tab</b>
                  <span>Turn on tab audio to hear questions.</span>
                </div>
              ) : (
                <>
                  {panel}
                  {toastView}
                </>
              ),
              floating.document.body,
            )
          : panel}
      </main>
      {dialog === 'preview' && (
        <Modal title="Shared screen" close={close} wide>
          {preview ? (
            <img className="screenPreview" src={preview} alt="Current shared screen" />
          ) : (
            <p>{cap.paused ? 'Capture paused' : 'Waiting for a screen image…'}</p>
          )}
          {canSee && (
            <div className="actions">
              <button
                className="primary"
                onClick={() => {
                  close()
                  submit('Analyze my screen', true)
                }}
              >
                <ScanText />
                Read screen
              </button>
            </div>
          )}
        </Modal>
      )}
      {dialog === 'start' && (
        <Start
          {...{ native, provider, language, auto, changeAuto, mode }}
          images={engine !== 'local'}
          error={error || (disconnected && disconnected + 'Answers will be basic local tips until it is.')}
          close={() => {
            cap.stop()
            closeSideWindow()
            close()
          }}
          starting={cap.starting}
          begin={start}
        />
      )}
      {dialog === 'knowledge' && (
        <Knowledge
          profile={profile}
          close={close}
          save={(p) => {
            setProfile(p)
            const saved = store('profile', p)
            close()
            if (saved) notify('Knowledge saved for your sessions.')
          }}
        />
      )}
      {dialog === 'settings' && (
        <Settings
          {...{ providers, provider, select, close, persist }}
          refresh={() => {
            void refresh()
            notify('Checking connections…')
          }}
          setPersist={(v) => {
            saveHistory(v)
            store('save', v)
          }}
        />
      )}
      {dialog === 'history' && (
        <History
          {...{ active, choose, close }}
          sessions={[...sessions.filter((s) => !active || s.id !== session.id), loadDemo()]}
          remove={(s) => {
            deleteSession(s.id)
          }}
        />
      )}
      {(dialog === 'unsaved' || dialog === 'exports') && (
        <Modal title="Unsaved sessions" close={close} clickAway={false}>
          <p role="alert">
            Storage is full or unavailable. Keep Thinkly open or export each session before quitting.
            Quitting may lose unsaved changes.
          </p>
          {unsaved.current.map((s) => (
            <button key={s.id} className="secondary exportUnstored" onClick={() => download(s)}>
              <Download /> Export {s.title}
            </button>
          ))}
          {dialog === 'unsaved' && (
            <div className="actions quitActions">
              <button className="secondary" onClick={close} data-autofocus>
                Keep open
              </button>
              <button
                className="secondary"
                onClick={() => {
                  discardOnce.current = true
                  post('quit')
                }}
              >
                Quit anyway
              </button>
              <button className="primary" onClick={requestQuit}>
                Retry save and quit
              </button>
            </div>
          )}
        </Modal>
      )}
      {dialog === 'shortcuts' && <Shortcuts close={close} />}
      {dialog === 'add' && (
        <Modal title="Add transcript line" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              const speaker = form.get('speaker') as Line['speaker']
              if (speech.current(String(form.get('text')), speaker, 'keyboard')) close()
              else setError('The session has ended, so this line was not added.')
            }}
          >
            <label>
              Speaker
              <select name="speaker">
                <option value="Them">Other person</option>
                <option>You</option>
              </select>
            </label>
            <label>
              Transcript
              <textarea name="text" maxLength={5000} rows={4} data-autofocus required />
            </label>
            {error && (
              <p className="warning" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <button className="primary">
                <Plus />
                Add line
              </button>
            </div>
          </form>
        </Modal>
      )}
      {!dialog && !menu && toastView}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
