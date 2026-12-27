import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CaptureSource, useCapture } from './useCapture'

type Bridge = { postMessage: (payload: Record<string, unknown>) => void }
const bridge = (globalThis as { webkit?: { messageHandlers?: { thinkly?: Bridge } } }).webkit
  ?.messageHandlers?.thinkly
export const onMac = !!bridge
export const post = (op: string, payload: Record<string, unknown> = {}) =>
  bridge?.postMessage({ op, ...payload })

// Native hit testing and the shapes of the frosted glass follow the actual DOM,
// including content height changes and menus. The rest of the display is free.
export function useGlassRegions() {
  useLayoutEffect(() => {
    if (!bridge) return
    let previous = ''
    let scheduled = 0
    let fallback = 0
    const surfaces = '[data-glass], .menu, dialog[open], .toast'
    function report() {
      window.clearTimeout(fallback)
      cancelAnimationFrame(scheduled)
      scheduled = 0
      fallback = 0
      const rects = Array.from(document.querySelectorAll<HTMLElement>(surfaces)).flatMap((el) => {
        const { left: x, top: y, width, height } = el.getBoundingClientRect()
        if (width < 1 || height < 1 || getComputedStyle(el).visibility === 'hidden') return []
        const radius = Math.min(height / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0)
        return [{ x, y, width, height, radius, blur: el.dataset.glass !== 'hit' }]
      })
      if (document.querySelector('dialog[open]')) {
        rects.push({ x: 0, y: 0, width: innerWidth, height: innerHeight, radius: 0, blur: false })
      }
      const encoded = JSON.stringify(rects)
      if (previous !== encoded) {
        post('regions', { rects })
        previous = encoded
      }
    }
    const schedule = () => {
      if (scheduled || fallback) return
      // WebKit may suspend animation frames before the first transparent
      // window has a visible region, or while a meeting occludes it.
      if (!document.hidden) scheduled = requestAnimationFrame(report)
      fallback = window.setTimeout(report, document.hidden ? 16 : 100)
    }
    const resize = new ResizeObserver(schedule)
    const observe = () => {
      resize.disconnect()
      document.querySelectorAll(surfaces).forEach((el) => resize.observe(el))
      schedule()
    }
    const changes = new MutationObserver((records) => {
      if (records.some((r) => r.type === 'childList' || r.attributeName === 'open')) observe()
      else schedule()
    })
    changes.observe(document.body, {
      childList: true,
      attributes: true,
      subtree: true,
      attributeFilter: ['class', 'style', 'open'],
    })
    observe()
    report()
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(scheduled)
      window.clearTimeout(fallback)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      changes.disconnect()
      resize.disconnect()
    }
  }, [])
}

type State = {
  active: boolean
  starting: boolean
  paused: boolean
  hasAudio: boolean
  hasScreen: boolean
  interim: string
  audioWarning: string
}
const idle: State = {
  active: false,
  starting: false,
  paused: false,
  hasAudio: false,
  hasScreen: false,
  interim: '',
  audioWarning: '',
}
type EventData = { type: string; text?: string; audio?: boolean; screen?: boolean; url?: string }
export function useMacCapture(options: Parameters<typeof useCapture>[0]) {
  const callbacks = useRef(options)
  useLayoutEffect(() => {
    callbacks.current = options
  })
  const [state, set] = useState(idle)
  const source = useRef<CaptureSource | null>(null)
  const frame = useRef<string | undefined>(undefined)
  const pending = useRef<((accepted: boolean) => void) | null>(null)
  const paused = useRef(false)
  const reset = useCallback(() => {
    source.current = null
    paused.current = false
    frame.current = undefined
    pending.current?.(false)
    pending.current = null
    set(idle)
  }, [])
  const stop = useCallback(() => {
    if (source.current) post('stop')
    reset()
  }, [reset])
  useEffect(() => {
    function receive(e: Event) {
      if (!source.current) return
      const message = (e as CustomEvent<EventData>).detail
      const { type, text, audio, screen, url } = message
      if (type === 'ended') {
        reset()
        return
      }
      if (type === 'error') {
        stop()
        callbacks.current.onError(text || 'Unable to start capture.')
        return
      }
      if (type === 'ready') {
        // Also sent after an interruption, perhaps just as the user pauses.
        set((s) => ({
          ...s,
          active: true,
          starting: false,
          hasAudio: !!audio,
          hasScreen: !!screen,
          audioWarning: '',
        }))
        pending.current?.(true)
        pending.current = null
        return
      }
      if (type === 'warning') {
        const audioWarning = text || 'Check recording permissions.'
        // Lost audio outlasts a pause. Other warnings would be stale on resume.
        if (audio === false || !paused.current)
          set((s) => ({ ...s, hasAudio: audio === false ? false : s.hasAudio, audioWarning, interim: '' }))
        callbacks.current.onError(audioWarning)
        return
      }
      if (paused.current) return
      // A blank or suspended shared window invalidates the last good image.
      if (type === 'frame')
        frame.current =
          url?.startsWith('data:image/jpeg;base64,/9j/') && url.length < 1_000_000 ? url : undefined
      if (type === 'interim')
        set((s) => ({ ...s, interim: text || '', audioWarning: text && s.hasAudio ? '' : s.audioWarning }))
      if (type === 'final' && text) {
        set((s) => ({ ...s, interim: '', audioWarning: s.hasAudio ? '' : s.audioWarning }))
        callbacks.current.onFinal(text, source.current === 'mic' ? 'You' : 'Them')
      }
    }
    window.addEventListener('thinkly-capture', receive)
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('thinkly-capture', receive)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [stop, reset])
  const start = (input: CaptureSource, language?: string) => {
    stop()
    source.current = input
    set({ ...idle, starting: true })
    return new Promise<boolean>((resolve) => {
      pending.current = resolve
      post('start', { source: input, language: language || options.language })
    })
  }
  function pause() {
    if (!source.current || paused.current) return
    paused.current = true
    frame.current = undefined
    set((s) => ({ ...s, paused: true, interim: '', audioWarning: s.hasAudio ? '' : s.audioWarning }))
    post('pause')
  }
  function resume() {
    if (!paused.current) return
    paused.current = false
    set((s) => ({ ...s, paused: false }))
    post('resume')
  }
  const getFrame = useCallback(() => frame.current, [])
  return { ...state, start, stop, pause, resume, getFrame, stream: null, level: 0 }
}
