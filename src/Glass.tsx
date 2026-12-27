import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
  type CSSProperties,
} from 'react'
import {
  AudioLines,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  CircleX,
  Copy,
  CornerDownLeft,
  EllipsisVertical,
  Eye,
  EyeOff,
  Image,
  MessageSquarePlus,
  Pause,
  Play,
  RefreshCw,
  SendHorizontal,
  Square,
  X,
  Zap,
  Plus,
  Download,
  FileText,
  Check,
  Sparkles,
} from 'lucide-react'
import { clock, download, formatLines, type Session, type Reply, type Source } from './data'
import { Pop } from './controls'
import { localAnswer } from './coach'

export function Mark() {
  return <img alt="" draggable={false} className="mark" src="/thinkly.svg" />
}

// Each piece can be moved independently, without a desktop-sized hit target.
export function Glass({
  name,
  label,
  children,
  reset,
  off = false,
}: {
  name: string
  label: string
  children: ReactNode
  reset: number
  off?: boolean
}) {
  const el = useRef<HTMLElement>(null)
  const offset = useRef<{ x: number; y: number } | null>(null)
  const [xy, move] = useState<{ x: number; y: number } | null>(null)
  const clamp = (x: number, y: number) => {
    const box = el.current!.getBoundingClientRect()
    return {
      x: Math.max(4, Math.min(innerWidth - box.width - 4, x)),
      y: Math.max(4, Math.min(innerHeight - box.height - 4, y)),
    }
  }
  useLayoutEffect(() => {
    move(null)
  }, [reset])
  useLayoutEffect(() => {
    if (!xy || !el.current) return
    const reposition = () =>
      move((old) => {
        if (!old || !el.current) return old
        const p = clamp(old.x, old.y)
        return old.x === p.x && old.y === p.y ? old : p
      })
    const observer = new ResizeObserver(reposition)
    observer.observe(el.current)
    window.addEventListener('resize', reposition)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', reposition)
    }
  }, [!!xy])
  const start = (e: PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement
    if (
      off ||
      e.button !== 0 ||
      innerWidth <= 750 ||
      target.closest('button,input,textarea,.menu') ||
      !target.closest('[data-drag]')
    )
      return
    const { left, top } = e.currentTarget.getBoundingClientRect()
    target.setPointerCapture(e.pointerId)
    offset.current = { x: e.clientX - left, y: e.clientY - top }
  }
  return (
    <section
      ref={el}
      aria-label={label}
      className={'glass ' + name}
      data-glass=""
      style={xy ? { left: xy.x, top: xy.y, transform: 'none', right: 'auto' } : undefined}
      onPointerDown={start}
      onPointerMove={(e) => {
        const d = offset.current
        if (d && el.current) move(clamp(e.clientX - d.x, e.clientY - d.y))
      }}
      onLostPointerCapture={() => (offset.current = null)}
      onDoubleClick={(e) => {
        if (
          (e.target as HTMLElement).closest('[data-drag]') &&
          !(e.target as HTMLElement).closest('button')
        )
          move(null)
      }}
    >
      {children}
    </section>
  )
}

export function Toolbar(p: {
  children: ReactNode
  reset: number
  start: () => void
  end: () => void
  pause: () => void
  active: boolean
  paused: boolean
  source: Source | null
  session: Session
  playing: boolean
  play: () => void
  ask: () => void
  toggle: () => void
  hidden: boolean
  level: number
  open: boolean
  menu: () => void
  listening: boolean
  detached: boolean
  back: () => void
}) {
  const demo = p.session.id === 'sample'
  const title = p.paused ? 'Resume' : 'Pause'
  const status = p.paused
    ? 'Paused'
    : p.listening
      ? 'Listening'
      : p.source === 'manual'
        ? 'Text only'
        : 'Screen'
  return (
    <Glass name="dock" label="Thinkly toolbar" reset={p.reset}>
      <div className="dockInner" data-drag>
        <div className="wordmark" title="Drag to move · Double-click to reset">
          <Mark />
          Thinkly
        </div>
        <span className="divider" />
        {p.active ? (
          <>
            {p.source !== 'manual' && (
              <button aria-label={title} className="pause" title={title} onClick={p.pause}>
                {p.paused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
              </button>
            )}
            <button title="End session" aria-label="End session" onClick={p.end} className="end">
              <Square fill="currentColor" />
            </button>
            <div className="monitor" title={status}>
              <AudioLines
                className={'meter ' + (p.listening && !p.paused ? 'live' : '')}
                style={{ '--level': 1 + p.level } as CSSProperties}
              />
              <time>{clock(p.session.duration)}</time>
              <span className="sr">{status}</span>
            </div>
          </>
        ) : (
          <>
            <button
              className="startNow"
              title="Start live session"
              aria-label="Start live session"
              onClick={p.start}
            >
              <Play fill="currentColor" />
              Start
            </button>
            {demo ? (
              <button title={p.playing ? 'Stop demo' : 'Play demo'} className="demo" onClick={p.play}>
                {p.playing ? <Pause fill="currentColor" /> : <AudioLines />}
                <span>Demo</span>
              </button>
            ) : (
              <span className="demo">Ended</span>
            )}
          </>
        )}
        <span className="divider opt" />
        <button className="command ask" aria-label="Ask AI" title="Ask AI" onClick={p.ask}>
          Ask AI <kbd>⌘</kbd>
          <kbd>
            <CornerDownLeft />
          </kbd>
        </button>
        {p.detached ? (
          <button className="command" onClick={p.back}>
            Bring back
          </button>
        ) : (
          <button
            className="command"
            aria-label={p.hidden ? 'Show panels' : 'Hide panels'}
            title="Show or hide panels"
            onClick={p.toggle}
          >
            {p.hidden ? 'Show' : 'Hide'}
            <kbd>⌘</kbd>
            <kbd>&#92;</kbd>
          </button>
        )}
        <button
          className="more"
          aria-label="More options"
          title="More options"
          aria-expanded={p.open}
          onClick={p.menu}
        >
          <EllipsisVertical />
        </button>
      </div>
      {p.children}
    </Glass>
  )
}

// Leaves powers such as x**2 alone.
const bold = /((?<![\w)\]*])\*\*(?=\S)[^\n]+?(?<=\S)\*\*(?!\*))/g
// While an answer streams in, its last bold phrase may not have ended yet.
function closeBold(text: string) {
  const end = text.replace(/[\s*]+$/, '')
  return /(?<![\w)\]*])\*\*(?=\S)[^\n]*$/.test(end.replace(bold, ' ')) ? end + '**' : end
}
function Emphasis({ text }: { text: string }) {
  return (
    <>{text.split(bold).map((part, i) => (i % 2 ? <strong key={i}>{part.slice(2, -2)}</strong> : part))}</>
  )
}
export function Text({ text, className = 'prose' }: { text: string; className?: string }) {
  return (
    <div className={className}>
      {text.split(/^```[^\n]*$/gm).map((block, index) =>
        index % 2 ? (
          <pre key={index}>
            <code>{block.replace(/^\n|\n$/g, '')}</code>
          </pre>
        ) : (
          block.split(/\n+/).map(
            (line, i) =>
              line && (
                <p key={index + '-' + i}>
                  <Emphasis text={line} />
                </p>
              ),
          )
        ),
      )}
    </div>
  )
}

// "Your greatest strength" and "a time you failed" are not terms to define.
const personal =
  /^(?:you|your|my|our|their|it|its|this|that|these|those|why|how|who|what|when|yourself)\b|^(?:on|in) |^(?:time|situation|challenge)s? (?:when|where|you)\b/i
function topic(session: Session) {
  if (session.id === 'sample') return 'A/B testing'
  const latest = session.lines.at(-1)?.text
  if (!latest) return ''
  const term = latest.match(
    /(?:what (?:is|are)|define|explain|describe|mean by|experience with|tell me about)\s+(?:an? |the )?([^?,.!]{2,65})/i,
  )?.[1]
  return term && !personal.test(term) ? term.trim() : ''
}
type InsightsProps = {
  compact: boolean
  session: Session
  reset: number
  active: boolean
  copy: (s: string) => void
  ask: (s: string, screen?: boolean) => void
  focus: () => void
  add: () => void
  interim: string
  playing: number
  warning: ReactNode
  canSee: boolean
  paused: boolean
  hasAudio: boolean
}
export function Insights(p: InsightsProps) {
  const { session, ask } = p
  const [view, change] = useState<'insights' | 'transcript' | 'notes'>('insights')
  const [summary, summarize] = useState(p.compact)
  const transcript = view === 'transcript' || p.playing >= 0
  const history = useRef<HTMLDivElement>(null)
  const bottom = useRef(0)
  const heardBox = useRef<HTMLParagraphElement>(null)
  const focus = topic(session)
  const latest = session.lines.at(-1)
  const lines = formatLines(session.lines)
  const notes =
    session.summary ||
    (summary && lines
      ? localAnswer({
          question: 'Summarize the meeting',
          profile: '',
          mode: session.mode,
          transcript: lines,
          history: '',
          hasImage: false,
        })
      : '')
  const ended = !p.active && session.id !== 'sample'
  const heard = p.active && !p.paused && !summary ? p.interim || latest?.text : ''
  // Follow new speech unless the user has scrolled up to read.
  useEffect(() => {
    const list = history.current
    if (!list) {
      bottom.current = 0
      return
    }
    const end = list.scrollHeight - list.clientHeight
    if (p.playing >= 0) list.children[p.playing]?.scrollIntoView({ block: 'nearest' })
    else if (list.scrollTop >= Math.min(bottom.current, end) - 20) list.scrollTop = end
    bottom.current = end
  }, [session.lines.length, transcript, p.interim, p.playing, p.paused, !!p.warning])
  useEffect(() => {
    if (heardBox.current) heardBox.current.scrollTop = heardBox.current.scrollHeight
  }, [heard, view, transcript])
  return (
    <Glass name="insights" label="Live Insights" reset={p.reset}>
      <div className="panelHead" data-drag>
        <b>{p.compact && <Sparkles fill="currentColor" />}Live Insights</b>
        <button
          title="Toggle summary"
          aria-pressed={summary && view === 'insights'}
          onClick={() => {
            summarize(!summary || view !== 'insights')
            change('insights')
          }}
        >
          {summary ? <Eye /> : <EyeOff />}
          <span>Summary</span>
        </button>
        <button
          className="logToggle"
          aria-pressed={transcript}
          onClick={() => change(transcript ? 'insights' : 'transcript')}
        >
          <AudioLines />
          {transcript ? 'Show actions' : 'Show transcript'}
        </button>
        <button
          className="smallBtn"
          title="Copy transcript"
          disabled={!lines}
          onClick={() => p.copy(lines)}
        >
          <Copy />
        </button>
      </div>
      {p.paused ? (
        <p className="listen">Capture paused</p>
      ) : p.warning ? (
        <p className="listen warn" role="status">
          {p.warning}
        </p>
      ) : null}
      {transcript ? (
        <div className="lines" ref={history}>
          {session.lines.map((line, i) => (
            <button
              key={i}
              onClick={() => ask(line.text)}
              title="Ask about this line"
              className={
                'line ' + (line.speaker === 'You' ? 'me' : 'them') + (i === p.playing ? ' speaking' : '')
              }
            >
              <time>{clock(line.at)}</time>
              <span>
                <b>
                  {line.speaker === 'You'
                    ? 'You'
                    : session.mode === 'Interview'
                      ? 'Interviewer'
                      : 'Speaker'}
                </b>
                {line.text}
              </span>
            </button>
          ))}
          {p.interim && <p>{p.interim}…</p>}
          {!session.lines.length && !p.interim && (
            <p>{p.hasAudio ? 'Listening for speech…' : 'Your transcript will appear here.'}</p>
          )}
        </div>
      ) : view === 'notes' ? (
        <article>
          <h2>Session notes</h2>
          <Text text={notes} />
        </article>
      ) : (
        <div className="suggestions">
          {summary && (
            <div className="recap">
              <h2>{session.id === 'sample' ? 'Interview introduction' : session.title}</h2>
              <Text text={notes || 'Waiting for the conversation to begin.'} />
            </div>
          )}
          {heard && (
            <p className="heard" ref={heardBox}>
              {heard}
            </p>
          )}
          <h2>Actions</h2>
          <ul>
            <li>
              <button onClick={() => ask(focus ? 'Define ' + focus : 'Answer their question')}>
                <span className="emoji">{focus ? '📘' : '💡'}</span>
                <span>{focus ? 'Define ' + focus : 'Answer their question'}</span>
              </button>
            </li>
            {p.canSee && (
              <li>
                <button onClick={() => ask('Analyze my screen', true)}>
                  <span className="emoji">🖥️</span>What’s on my screen?
                </button>
              </li>
            )}
            <li>
              <button onClick={() => ask('Give me helpful information')}>
                <span className="emoji">✨</span>Give me helpful information
              </button>
            </li>
            <li>
              <button
                aria-label="Suggest follow-up questions"
                onClick={() => ask('Suggest follow-up questions')}
              >
                <span className="emoji">💬</span>Suggest follow-up questions
              </button>
            </li>
          </ul>
        </div>
      )}
      <footer className="insightsFoot">
        {p.active && (
          <button onClick={p.add}>
            <Plus />
            Add a line
          </button>
        )}
        {ended && session.summary && (
          <button onClick={() => change(view === 'notes' ? 'insights' : 'notes')}>
            <FileText />
            {view === 'notes' ? 'Actions' : 'Session notes'}
          </button>
        )}
        {ended && (
          <button onClick={() => download(session)}>
            <Download />
            Export
          </button>
        )}
        <button className="promptLink" onClick={p.focus}>
          Click to ask Thinkly
        </button>
      </footer>
    </Glass>
  )
}
type ResponseProps = {
  compose: ReactNode
  session: Session
  index: number
  jump: (i: number) => void
  pending: Reply | null
  stop: () => void
  close: () => void
  copy: (s: string, from?: Window) => Promise<boolean | void>
  bookmark: () => void
  fresh: () => void
  ask: (q: string, screen?: boolean) => void
  reset: number
  floating: boolean
  pip: () => void
  active: boolean
  end: () => void
  paused: boolean
  pause?: () => void
  focus: () => void
  auto: boolean
  changeAuto: (value: boolean) => void
  canSee: boolean
  warning: ReactNode
  compact: boolean
  interim: string
  hasAudio?: boolean
}
export function Response(p: ResponseProps) {
  const reply = p.pending ?? p.session.replies[p.index]
  const text = p.pending || reply?.cut ? closeBold(reply.text) : (reply?.text ?? '')
  const waiting = !!p.pending && !text
  // The user may still be reading this aloud when the next question lands.
  const kept = p.session.replies[p.index]
  const shown = useRef({
    index: p.index,
    question: kept?.question as string | undefined,
    text: kept?.text ?? '',
  })
  const earlier = waiting && p.active ? kept : undefined
  const [elapsed, time] = useState(0)
  const [copied, mark] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  // Start each answer at the top, but stay put while it grows or is replaced by
  // its finished copy.
  useLayoutEffect(() => {
    if (waiting) {
      if (content.current) content.current.scrollTop = 0
      shown.current = { index: p.index, question: undefined, text: '' }
      return
    }
    const before = shown.current
    shown.current = { index: p.index, question: reply?.question, text }
    const same = before.question === reply?.question && text.startsWith(before.text.replace(/\*+$/, ''))
    if (content.current && !same) content.current.scrollTop = 0
  }, [waiting, p.index, reply?.question, text])
  useEffect(() => {
    mark(false)
    if (!p.pending) return
    time(0)
    const start = performance.now()
    const tick = setInterval(() => time(Math.floor((performance.now() - start) / 1000)), 500)
    return () => clearInterval(tick)
  }, [p.index, p.pending?.question, p.session.id])
  return (
    <Glass label="AI Response" name="response" reset={p.reset} off={p.floating}>
      <div className="panelHead" data-drag>
        <b>
          <Mark />
          AI Response
        </b>
        {reply && <h3 title={reply.question}>{reply.question}</h3>}
        {p.pending ? (
          <button title="Cancel answer" onClick={p.stop} className="smallBtn">
            <Square fill="currentColor" />
          </button>
        ) : (
          <Pop
            title="Answer options"
            label={<Zap fill={reply?.saved ? 'currentColor' : 'none'} />}
            className="smallBtn"
          >
            {reply && (
              <>
                <button aria-pressed={!!reply.saved} onClick={p.bookmark}>
                  <Bookmark />
                  {reply.saved ? 'Unsave answer' : 'Save answer'}
                </button>
                <button onClick={() => p.ask(reply.question, reply.question === 'Analyze my screen')}>
                  <RefreshCw />
                  Regenerate answer
                </button>
              </>
            )}
            <button
              disabled={p.index === 0 || !p.session.replies.length}
              onClick={() => p.jump(p.index < 0 ? p.session.replies.length - 1 : p.index - 1)}
            >
              <ChevronLeft />
              Previous answer
            </button>
            <button
              disabled={p.index < 0 || p.index >= p.session.replies.length - 1}
              onClick={() => p.jump(p.index + 1)}
            >
              <ChevronRight />
              Next answer
            </button>
            <button onClick={p.fresh}>
              <MessageSquarePlus />
              New chat
            </button>
            <button aria-pressed={p.auto} onClick={() => p.changeAuto(!p.auto)}>
              <Zap />
              Auto-answer {p.auto ? 'on' : 'off'}
            </button>
          </Pop>
        )}
        <button
          title="Copy answer"
          className="smallBtn"
          disabled={!reply?.text}
          onClick={async (e) => {
            // Only the window that was clicked may use the clipboard.
            const from = e.currentTarget.ownerDocument.defaultView ?? window
            const plain = text.replace(bold, (phrase) => phrase.slice(2, -2))
            if ((await p.copy(plain, from)) === false) return
            mark(true)
            setTimeout(() => mark(false), 1400)
          }}
        >
          {copied ? <Check /> : <Copy />}
        </button>
        <button
          title={p.floating ? 'Return to Thinkly' : 'Close answer'}
          onClick={p.floating ? p.pip : p.close}
          className="smallBtn"
        >
          <CircleX />
        </button>
      </div>
      {p.floating || !p.compact || !p.active ? null : p.paused ? (
        <p className="listen">Capture paused</p>
      ) : p.warning ? (
        <p className="listen warn" role="status">
          {p.warning}
        </p>
      ) : null}
      {p.floating && p.active && (
        <div className={'audioStatus' + (p.warning && !p.paused ? ' warn' : '')}>
          {p.paused ? (
            'Capture paused'
          ) : p.warning ? (
            p.warning
          ) : p.interim ? (
            <span className="newest">{p.interim}</span>
          ) : (p.hasAudio ?? p.pause) ? (
            'Listening'
          ) : p.pause ? (
            'Screen only, no audio'
          ) : (
            'Text only'
          )}
        </div>
      )}
      <div className="answerView" ref={content} aria-live="polite">
        {!reply ? (
          <button onClick={p.focus} className="emptyQuestion">
            {p.auto && p.active && !p.paused ? 'Waiting for the next question…' : 'Ask Thinkly a question'}
          </button>
        ) : (
          <>
            {reply.warning && <p className="warning">{reply.warning} Showing local coaching.</p>}
            {waiting ? (
              <>
                <div className="progress">
                  Thinking… <span>{elapsed}s</span>
                </div>
                {earlier && (
                  <details className="previousReply" key={reply.question}>
                    <summary>Previous answer · {earlier.question}</summary>
                    <Text className="earlier" text={earlier.text} />
                  </details>
                )}
              </>
            ) : (
              <Text text={text} />
            )}
            {!p.pending && reply.cut && (
              <div className="cut">Stopped early. Regenerate for the full answer.</div>
            )}
            {!p.pending && reply.seconds && (
              <div className="trace">
                {reply.engine} · {reply.seconds}s
              </div>
            )}
          </>
        )}
      </div>
      {p.compose}
      {p.floating && (
        <footer className="floatingTools">
          <button onClick={p.focus}>Ask AI</button>
          {p.canSee && (
            <button onClick={() => p.ask('Analyze my screen', true)}>
              <Image />
              Read screen
            </button>
          )}
          {p.pause && <button onClick={p.pause}>{p.paused ? 'Resume' : 'Pause'}</button>}
          {p.active && <button onClick={p.end}>End session</button>}
        </footer>
      )}
    </Glass>
  )
}
export function Composer(p: {
  draft: string
  edit: (s: string) => void
  close: () => void
  canSee: boolean
  submit: (q: string, screen?: boolean) => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  const send = () => p.submit(p.draft.trim() || 'Answer their question')
  return (
    <div className="composer">
      <Mark />
      <textarea
        rows={1}
        value={p.draft}
        maxLength={6000}
        onChange={(e) => p.edit(e.target.value)}
        aria-label="Ask Thinkly"
        placeholder="Ask anything about the conversation"
        ref={ref}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            e.stopPropagation()
            send()
          }
        }}
      />
      {p.canSee && (
        <button onClick={() => p.submit('Analyze my screen', true)} title="Read screen">
          <Image />
        </button>
      )}
      <button title="Send question" className="send" onClick={send}>
        <SendHorizontal />
      </button>
      <button title="Close question" onClick={p.close}>
        <X />
      </button>
    </div>
  )
}
