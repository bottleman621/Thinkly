import { isQuestionFragment, joinSpeech } from './coach.ts'

// Browser implementations still ship both prefixed and standard Web Speech interfaces.
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  processLocally?: boolean
  start(track?: MediaStreamTrack): void
  abort(): void
  onresult: (event: SpeechRecognitionEvent) => void
  onerror: (event: SpeechRecognitionErrorEvent) => void
  onend: () => void
}

interface RecognitionConstructor {
  new (): Recognition
  available?(options: { langs: string[]; processLocally: boolean }): Promise<string>
}

interface SpeechOptions {
  shared: boolean
  language: string
  onInterim: (text: string) => void
  onFinal: (text: string) => void
  onError: (message: string) => void
  /** A recoverable gap. An empty message means recognition is back. */
  onIssue?: (message: string) => void
  /** True while the selected track still carries sound. */
  speaking?: () => boolean
}

// An old implementation silently ignores start(track) and listens to the mic.
// Function.length is zero even in Chrome versions that support the overload.
export function acceptsAudioTrack(userAgent: string) {
  if (/Android|iPhone|iPad/.test(userAgent)) return false
  return (
    Number(userAgent.match(/Chrome\/(\d+)/)?.[1]) >= 135 ||
    Number(userAgent.match(/Firefox\/(\d+)/)?.[1]) >= 160
  )
}

const append = (text: string, next: string) =>
  text && isQuestionFragment(text) ? joinSpeech(text, next) : (text + ' ' + next).trim()

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')
/** True when `next` is a new sentence and not a correction of the words shown. */
function startsOver(shown: string, next: string, final: boolean) {
  const [before, after] = [letters(shown), letters(next)]
  if (before.length < 8 || !after) return false
  // Provisional text only grows or changes a little. After a pause, a much
  // shorter one belongs to the next sentence.
  if (!final) return after.length * 2 <= before.length && !before.startsWith(after)
  const parts = Array.from({ length: before.length - 2 }, (_, i) => before.slice(i, i + 3))
  return parts.filter((part) => after.includes(part)).length < parts.length / 4
}

export function transcribe(track: MediaStreamTrack, options: SpeechOptions) {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  const engineType = browser.SpeechRecognition || browser.webkitSpeechRecognition
  const useTrack = acceptsAudioTrack(navigator.userAgent)
  if (!engineType || (options.shared && !useTrack)) {
    throw new Error('Use the latest desktop Chrome for live transcription.')
  }
  const Engine = engineType
  const language = options.language || 'en-US'
  let current: Recognition | undefined
  let stopped = false
  let retries = 0
  let offline = 0
  let restart: number | undefined
  let quiet: number | undefined
  let steady: number | undefined

  function connected() {
    window.clearTimeout(steady)
    if (offline > 3) options.onIssue?.('')
    offline = 0
  }

  function listen(local: boolean) {
    if (stopped || track.readyState !== 'live') return
    const engine = (current = new Engine())
    engine.lang = language
    engine.interimResults = true
    engine.continuous = true
    if (local) engine.processLocally = true
    let finalCount = 0
    let pending = ''
    let shown: string[] = []
    let changed = 0
    const started = performance.now()
    // After an outage, a quiet call may bring no words for minutes.
    if (offline) steady = window.setTimeout(connected, 10_000)

    function retry(delay: number) {
      window.clearTimeout(quiet)
      window.clearTimeout(steady)
      current = undefined
      if (pending) options.onFinal(pending)
      options.onInterim('')
      // Hidden pages round timers up to a second. Words spoken meanwhile are lost.
      const settled = performance.now() - started > 1000
      if (delay <= 100 && settled && globalThis.document?.hidden)
        queueMicrotask(() => !current && listen(local))
      else restart = window.setTimeout(() => listen(local), delay)
    }

    function reconnect() {
      // Calls outlast short outages. Keep trying for as long as it is shared.
      if (++offline === 4) options.onIssue?.('Speech recognition lost its connection. Reconnecting…')
      retry(offline > 1 ? Math.min((offline - 1) * 500, 4000) : 100)
    }

    function fail(message: string) {
      // A terminal error is often followed by onend. Neither it nor the
      // silence timer should reopen the input or commit stale text.
      current = undefined
      window.clearTimeout(quiet)
      window.clearTimeout(steady)
      options.onInterim('')
      options.onError(message)
    }

    engine.onresult = ({ results }) => {
      if (current !== engine) return
      retries = 0
      connected()
      const finals: string[] = []
      const words: string[] = []
      let interim = ''
      for (let i = finalCount; i < results.length; i++) {
        const result = results[i]
        let text = result[0]?.transcript.trim() ?? ''
        if (result.isFinal) {
          finalCount = i + 1
          // A blank final has nothing better. Keep the words already on screen.
          text ||= shown.slice(i, i + 1 < results.length ? i + 1 : undefined).reduce(append, '')
          if (!text) continue
          // A single cumulative event can finalize multiple adjacent chunks.
          // Preserve separate complete questions from the same event.
          const previous = finals.at(-1)
          if (previous && isQuestionFragment(previous)) {
            finals[finals.length - 1] = joinSpeech(previous, text)
          } else finals.push(text)
        } else if (text) {
          words[i] = text
          interim = append(interim, text)
        }
      }
      // Chrome can drop a sentence after a pause without ever finishing it.
      if (
        pending &&
        performance.now() - changed >= 500 &&
        startsOver(pending, finals[0] ?? interim, finals.length > 0)
      )
        finals.unshift(pending)
      for (const final of finals) {
        if (current !== engine) return
        options.onFinal(final)
      }
      const text = interim
      // An empty update is not a correction. The quiet timer settles the phrase.
      if (!text && !finals.length) return
      shown = words
      if (pending === text) return
      pending = text
      changed = performance.now()
      options.onInterim(text)
      window.clearTimeout(quiet)
      // Some shared tabs stop sending samples in silence, leaving Chrome's last
      // result interim indefinitely. Commit the stable phrase once and rotate
      // the recognizer so a late final can't trigger a duplicate response.
      const since = performance.now()
      const commit = () => {
        if (current !== engine) return
        // A stalled result is not a pause if the speaker is still talking.
        if (options.speaking?.() && performance.now() - since < 3500) {
          quiet = window.setTimeout(commit, 250)
          return
        }
        retry(60)
        engine.abort()
      }
      if (text) quiet = window.setTimeout(commit, 1450)
    }
    engine.onerror = ({ error }) => {
      if (current !== engine) return
      if (error === 'no-speech') {
        connected()
        return retry(100)
      }
      if (error === 'network' || error === 'aborted') return reconnect()
      if (error === 'not-allowed' || error === 'service-not-allowed') {
        fail('Speech recognition was blocked. Check browser permissions.')
      } else if (error === 'language-not-supported') {
        fail('Speech recognition is unavailable in this language.')
      } else {
        fail(`Speech recognition stopped (${error}). Check your connection and retry.`)
      }
    }
    engine.onend = () => {
      if (current !== engine) return
      // Chrome periodically ends even a continuous session.
      if (performance.now() - started > 1000) retries = 0
      else if (++retries > 3) return reconnect()
      retry(80)
    }
    try {
      if (useTrack) engine.start(track)
      else engine.start() // Only for explicitly selected microphone input.
    } catch {
      fail('Unable to start speech recognition. Check browser permissions.')
    }
  }

  // Prefer an installed language pack. Never start a large download mid-call.
  async function start() {
    let local = false
    if (Engine.available) {
      let timeout: number | undefined
      try {
        local =
          (await Promise.race([
            Engine.available({ langs: [language], processLocally: true }),
            new Promise((resolve) => {
              timeout = window.setTimeout(resolve, 600)
            }),
          ])) === 'available'
      } catch {
        /* Some browsers restrict the on-device feature. */
      } finally {
        window.clearTimeout(timeout)
      }
    }
    listen(local)
  }
  void start().catch(() => {
    if (!stopped) options.onError('Unable to initialize speech recognition.')
  })

  return () => {
    stopped = true
    window.clearTimeout(restart)
    window.clearTimeout(quiet)
    window.clearTimeout(steady)
    const old = current
    current = undefined
    old?.abort()
  }
}
