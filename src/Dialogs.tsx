import { onMac } from './mac'
import { useLayoutEffect, useState, useRef } from 'react'
import {
  AudioLines,
  Monitor,
  Mic,
  Keyboard,
  Check,
  Upload,
  RefreshCcw,
  Trash2,
  Download,
  Search,
  BookOpen,
  ArrowUpRight,
  Bookmark,
  Clock3,
  Radio,
  ShieldCheck,
} from 'lucide-react'
import { Modal, Toggle, EngineIcon } from './controls'
import {
  clock,
  download,
  initialProfile,
  type Provider,
  type Session,
  type Profile,
  type Source,
  type Mode,
} from './data'
import { importContext } from './importContext'

type Close = { close: () => void }
export type Setup = {
  float: boolean
  title: string
  source: Source
  captions: boolean
  frames: boolean
  language: string
}
const sources = [
  [
    'tab',
    onMac ? 'Meeting window with audio' : 'Meeting tab with audio',
    onMac
      ? 'Choose the Zoom window to hear the call and read the screen.'
      : 'Choose the Zoom tab and share its audio in Chrome.',
    AudioLines,
  ],
  ['screen', 'Screen or window', 'Share a slide, a question, or a Zoom window with captions.', Monitor],
  ['mic', 'Microphone', 'Practice out loud or capture a conversation in the room.', Mic],
  ['manual', 'Text only', 'Type questions without sharing your screen or audio.', Keyboard],
] as const
export function Start({
  native,
  mode,
  close,
  begin,
  starting,
  provider,
  images,
  language,
  auto,
  changeAuto,
  error,
}: Close & {
  native: boolean
  mode: Mode
  begin: (setup: Setup) => void
  starting: boolean
  provider: Provider
  images: boolean
  language: string
  auto: boolean
  changeAuto: (v: boolean) => void
  error: string
}) {
  const [setup, set] = useState<Setup>({
    title: '',
    source: 'tab',
    captions: false,
    frames: true,
    float: true,
    language,
  })
  const notice = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (error && !starting) notice.current?.scrollIntoView({ block: 'nearest' })
  }, [error, starting])
  const change = (values: Partial<Setup>) => set({ ...setup, ...values })
  const screen = ['tab', 'screen'].includes(setup.source)
  return (
    <Modal title="Start live session" close={close} clickAway={!starting}>
      <form
        className="setup"
        onSubmit={(e) => {
          e.preventDefault()
          begin(setup)
        }}
      >
        {error && (
          <p className="warning" role="alert" ref={notice}>
            {error}
          </p>
        )}
        <label>
          Session name
          <input
            placeholder={'New ' + mode.toLowerCase()}
            maxLength={80}
            value={setup.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        <div className="sourceOptions">
          {sources.map(([source, name, detail, Icon]) => (
            <button
              key={source}
              type="button"
              aria-pressed={source === setup.source}
              onClick={() => change({ source, captions: source === 'screen' && native })}
            >
              <Icon />
              <span>
                <b>{name}</b>
                <small>{detail}</small>
              </span>
              <i>{source === setup.source && <Check size={12} />}</i>
            </button>
          ))}
        </div>
        {(setup.source === 'tab' || setup.source === 'mic') && (
          <label className="setting">
            Spoken language
            <select value={setup.language} onChange={(e) => change({ language: e.target.value })}>
              {Object.entries({
                'en-US': 'English (US)',
                'en-GB': 'English (UK)',
                'th-TH': 'Thai',
                'es-ES': 'Spanish',
                'fr-FR': 'French',
                'de-DE': 'German',
                'zh-CN': 'Mandarin',
                'ja-JP': 'Japanese',
                'hi-IN': 'Hindi',
                'pt-BR': 'Portuguese',
                'ko-KR': 'Korean',
              }).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {setup.source !== 'manual' && (
          <Toggle label="Auto-answer questions" on={auto} change={changeAuto} />
        )}
        {!onMac && setup.source === 'tab' && (
          <Toggle
            label="Float answers over the call"
            on={setup.float}
            change={(value) => change({ float: value })}
          />
        )}
        {screen && images && (
          <Toggle
            label={'Include a screen image with each request'}
            on={setup.frames}
            change={(frames) => change({ frames })}
          />
        )}
        {screen && native && (
          <Toggle
            label="Read visible questions locally on Mac"
            on={setup.captions}
            change={(captions) => change({ captions })}
          />
        )}
        {mode === 'Interview' && provider.id === 'codex' && provider.detail.includes('Astra') && (
          <div className="modelHint">{provider.detail}</div>
        )}
        <p className="fine">
          {setup.source !== 'manual' && 'Get permission for AI and call capture. '}
          {['mic', 'tab'].includes(setup.source) &&
            (onMac ? 'Apple may process speech online. ' : 'Chrome may process audio online. ')}
          {onMac &&
            setup.source === 'tab' &&
            'Sharing a window can include other audio from its app. Sharing a display can include all system audio. '}
          {provider.id !== 'local'
            ? 'Your questions, transcript, saved knowledge' +
              (screen && setup.frames ? ' and screen images' : '') +
              ' go to ' +
              provider.name +
              '.'
            : 'Local coach uses text only.'}
          {screen && setup.captions && ' Screen questions from the lower half enter the transcript.'}
        </p>
        <div className="actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={starting}>
            <Radio />
            {starting ? 'Connecting…' : screen ? 'Choose screen' : 'Start session'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function Knowledge({
  profile,
  save,
  close,
}: Close & { profile: Profile; save: (p: Profile) => void }) {
  const [p, set] = useState(profile)
  const [message, note] = useState('')
  const [choices, list] = useState<{ title: string; text: string }[]>([])
  const [query, search] = useState('')
  const [reading, setReading] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  // The draft can change while a file is being read.
  const latest = useRef(p)
  useLayoutEffect(() => {
    latest.current = p
  })
  function add(text: string) {
    const old = latest.current
    const joined = [old.background, text].filter(Boolean).join('\n\n')
    note(
      joined.length > 39000
        ? 'Only the first 39,000 characters fit. Check the text below.'
        : 'Added to your draft. Review it before saving.',
    )
    set({ ...old, background: joined.slice(0, 39000) })
    list([])
  }
  return (
    <Modal title="Knowledge" close={close} wide clickAway={false}>
      <p>
        Your notes help Thinkly answer in your voice. Only saved details are sent with questions in your own
        sessions. The demo uses a fictional profile.
      </p>
      <div className="fields">
        <label>
          Your name
          <input
            placeholder="First name"
            maxLength={80}
            value={p.name}
            onChange={(e) => set({ ...p, name: e.target.value })}
          />
        </label>
        <label>
          Role or goal
          <input
            placeholder="Product designer"
            maxLength={180}
            value={p.role}
            onChange={(e) => set({ ...p, role: e.target.value })}
          />
        </label>
      </div>
      <label>
        Background and experience
        <textarea
          rows={7}
          maxLength={39000}
          value={p.background}
          placeholder="Paste a résumé, projects or metrics…"
          onChange={(e) => set({ ...p, background: e.target.value })}
        />
      </label>
      <div className="importBar">
        <button className="secondary" disabled={reading} onClick={() => file.current?.click()}>
          <Upload />
          Import file
        </button>
        <small>PDF, TXT, Markdown or ChatGPT conversations.json</small>
      </div>
      <input
        type="file"
        hidden
        ref={file}
        accept=".md,.txt,.markdown,.json,.pdf"
        onChange={async (e) => {
          const selected = e.target.files?.[0]
          e.target.value = ''
          if (!selected) return
          list([])
          note('Reading file…')
          setReading(true)
          try {
            const docs = await importContext(selected)
            if (docs.length === 1 && !selected.name.toLowerCase().endsWith('.json')) add(docs[0].text)
            else {
              list(docs)
              note('Choose a conversation to add only your messages.')
              search('')
            }
          } catch (err) {
            note((err as Error).message)
          } finally {
            setReading(false)
          }
        }}
      />
      {message && <small role="status">{message}</small>}
      {!!choices.length && (
        <>
          <input
            placeholder="Search conversation titles"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="choices">
            {choices
              .filter((c) => c.title.toLowerCase().includes(query.toLowerCase()))
              .slice(0, 80)
              .map(({ title, text }, i) => (
                <button key={i} onClick={() => add(text)}>
                  {title}
                  <ArrowUpRight />
                </button>
              ))}
          </div>
        </>
      )}
      <label>
        Answer preferences
        <textarea
          rows={2}
          maxLength={1800}
          value={p.instructions}
          aria-describedby="answer-style-help"
          placeholder="Explain tradeoffs to a CTO, or use plain language for a new teammate."
          onChange={(e) => set({ ...p, instructions: e.target.value })}
        />
      </label>
      <small id="answer-style-help">
        By default, connected assistants make a case with evidence and use technical terms when they fit.
        Describe your audience or preferred tone here to change that style.
      </small>
      <div className="actions">
        <button
          className="textbutton"
          disabled={reading}
          onClick={() => {
            set(initialProfile)
            list([])
            note('Draft cleared. Save to remove your stored details.')
          }}
        >
          Clear draft
        </button>
        <button className="primary" disabled={reading} onClick={() => save(p)}>
          <BookOpen />
          Save knowledge
        </button>
      </div>
    </Modal>
  )
}

export function History({
  sessions,
  active,
  choose,
  remove,
  close,
}: Close & {
  sessions: Session[]
  active: boolean
  choose: (s: Session, index?: number) => void
  remove: (s: Session) => void
}) {
  const [query, set] = useState('')
  const [saved, filter] = useState(false)
  const [confirm, ask] = useState('')
  const filtered = sessions.filter(
    (s) =>
      (!saved || s.replies.some((r) => r.saved)) &&
      [s.title, ...s.lines.map((l) => l.text), ...s.replies.map((r) => r.question + ' ' + r.text)]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  return (
    <Modal title="Session history" close={close} wide>
      <div className="search">
        <Search />
        <input
          value={query}
          placeholder="Search sessions, transcripts and answers"
          onChange={(e) => set(e.target.value)}
        />
        <button aria-pressed={saved} title="Saved answers" onClick={() => filter(!saved)}>
          <Bookmark />
        </button>
      </div>
      {active && <small>End the current session to open a previous one.</small>}
      {!filtered.length && (
        <div className="empty">
          <Clock3 />
          {query || saved ? 'No matches found.' : 'Your completed sessions will appear here.'}
        </div>
      )}
      {filtered.map((s) => (
        <div className="historyItem" key={s.id}>
          <div className="historyLine">
            <button className="details" onClick={() => choose(s)} disabled={active}>
              <b>{s.title}</b>
              <small>
                {s.id === 'sample' ? 'Interactive demo' : new Date(s.started).toLocaleString()} ·{' '}
                {clock(s.duration)} · {s.replies.length} answers
              </small>
            </button>
            <button className="icon" title="Export session" onClick={() => download(s)}>
              <Download />
            </button>
            {s.id !== 'sample' &&
              (confirm === s.id ? (
                <button className="danger" onClick={() => remove(s)}>
                  Delete?
                </button>
              ) : (
                <button className="icon" title="Delete session" onClick={() => ask(s.id)}>
                  <Trash2 />
                </button>
              ))}
          </div>
          {saved &&
            s.replies.map(
              (r, i) =>
                r.saved && (
                  <button key={i} className="savedLine" disabled={active} onClick={() => choose(s, i)}>
                    <Bookmark />
                    {r.question}
                  </button>
                ),
            )}
        </div>
      ))}
    </Modal>
  )
}

export function Settings({
  close,
  providers,
  refresh,
  provider,
  select,
  persist,
  setPersist,
}: Close & {
  providers: Provider[]
  refresh: () => void
  provider: Provider
  select: (id: string) => void
  persist: boolean
  setPersist: (v: boolean) => void
}) {
  return (
    <Modal title="Settings" close={close}>
      <div className="setting">
        <b>Answer with</b>
        <button className="textbutton" onClick={refresh}>
          <RefreshCcw />
          Refresh
        </button>
      </div>
      {providers.map((p) => (
        <button className="provider" key={p.id} disabled={!p.available} onClick={() => select(p.id)}>
          <EngineIcon id={p.id} />
          <span>
            {p.name}
            <small>{p.detail}</small>
          </span>
          {provider.id === p.id && <Check className="tick" />}
        </button>
      ))}
      <p>
        ChatGPT uses the existing Codex sign-in on this Mac. Add relevant messages in Knowledge to give
        Thinkly context from past chats. Interview mode uses Medium reasoning with Fast service, which uses
        more of your plan.
      </p>
      <hr />
      <Toggle
        label={onMac ? 'Save sessions on this Mac' : 'Save sessions in this browser'}
        on={persist}
        change={setPersist}
      />
      <p className="fine">
        <ShieldCheck />
        Your profile and saved sessions stay on this device. Audio and images are excluded from history.
        Turning saving off also applies to the current session. Export it if you want a copy.
      </p>
      <div className="actions">
        <button className="primary" onClick={close}>
          Done
        </button>
      </div>
    </Modal>
  )
}

export function Shortcuts({ close }: Close) {
  return (
    <Modal title="Keyboard shortcuts" close={close}>
      <p>
        {onMac
          ? 'Ask and show or hide work across apps while Thinkly is listening. Other shortcuts require Thinkly to be focused.'
          : 'Use these shortcuts while Thinkly is focused.'}
      </p>
      {Object.entries({
        'Ask or answer the latest question': '⌘ Enter',
        'Read the screen': '⌘ Shift Enter',
        'Focus the question box': '⌘ K',
        'New chat in this session': '⌘ R',
        'Pause or resume capture': '⌘ Shift P',
        ...(!onMac ? { 'Toggle floating window': '⌘ Shift O' } : {}),
        'Show or hide panels': '⌘ \\',
        'Show shortcuts': '?',
        'Cancel answer or close dialog': 'Esc',
      }).map(([label, k]) => (
        <div className="setting" key={label}>
          {label}
          <kbd>{k}</kbd>
        </div>
      ))}
    </Modal>
  )
}
