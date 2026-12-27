import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { transcribe } from './speech'
import { getDisplayMediaKeepingFocus } from './sideWindow'

export type CaptureSource = 'tab' | 'mic' | 'screen'

interface Options {
  language: string
  onFinal: (text: string, speaker: 'Them' | 'You') => void
  onError: (message: string) => void
}

interface Session {
  stream: MediaStream
  language: string
  video?: HTMLVideoElement
  paused: boolean
  heard?: boolean
  stopAudio?: () => void
}

function release(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop())
}

function openSource(source: CaptureSource) {
  if (source === 'mic') {
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    })
  }
  const options = {
    video: { displaySurface: source === 'tab' ? 'browser' : undefined, frameRate: 5 },
    audio: source === 'tab' ? { suppressLocalAudioPlayback: false } : false,
    selfBrowserSurface: 'exclude',
    systemAudio: 'include',
    windowAudio: 'window',
    surfaceSwitching: 'exclude',
  }
  return getDisplayMediaKeepingFocus(options as DisplayMediaStreamOptions)
}

function captureError(error: unknown, source: CaptureSource) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') {
      return source === 'mic'
        ? 'Microphone permission was declined.'
        : 'Sharing was cancelled or blocked. Allow screen recording for your browser and retry.'
    }
    if (error.name === 'NotReadableError')
      return 'The selected input could not be read. Check system permissions.'
    if (error.name === 'NotFoundError') return 'No compatible input was found.'
  }
  return 'Capture is unavailable. Open this app in desktop Chrome on localhost or HTTPS.'
}

// The meter only observes the selected track. Never play it into the meeting.
function meter(stream: MediaStream, onLevel: (value: number) => void) {
  let context: AudioContext | undefined
  let timer: number | undefined
  let level = (_size: number) => 0
  try {
    context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 32768
    context.createMediaStreamSource(stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    level = (size) => {
      analyser.getFloatTimeDomainData(samples)
      const energy = samples.subarray(-size).reduce((sum, v) => sum + v * v, 0)
      return Math.min(1, Math.sqrt(energy / size) * 6)
    }
    timer = window.setInterval(() => onLevel(level(1024)), 100)
  } catch {
    /* Metering is optional on devices without Web Audio. */
  }
  return {
    // The last half second or so. Hidden pages rarely run the timer above.
    recent: () => level(32768),
    stop() {
      window.clearInterval(timer)
      void context?.close().catch(() => {})
    },
  }
}

export function useCapture(options: Options) {
  const callbacks = useRef(options)
  useLayoutEffect(() => {
    callbacks.current = options
  }, [options])
  const session = useRef<Session | null>(null)
  const generation = useRef(0)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [starting, setStarting] = useState(false)
  const [paused, setPaused] = useState(false)
  const [hasAudio, setHasAudio] = useState(false)
  const [audioWarning, setAudioWarning] = useState('')
  const [level, setLevel] = useState(0)
  const [interim, setInterim] = useState('')

  const stop = useCallback(() => {
    generation.current++
    const current = session.current
    session.current = null
    if (current) {
      current.stopAudio?.()
      if (current.video) current.video.srcObject = null
      release(current.stream)
    }
    setStream(null)
    setStarting(false)
    setPaused(false)
    setHasAudio(false)
    setAudioWarning('')
    setInterim('')
    setLevel(0)
  }, [])

  useEffect(() => {
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [stop])

  const audioFailed = useCallback(
    (current: Session, message: string) => {
      if (current !== session.current) return
      if (current.video) {
        current.stopAudio?.()
        current.stopAudio = undefined
        // Keep the shared track. Resume can start recognition again.
        setInterim('')
        setLevel(0)
        setHasAudio(false)
        setAudioWarning(message)
        callbacks.current.onError(message + ' Screen sharing is still on.')
      } else {
        stop()
        callbacks.current.onError(message)
      }
    },
    [stop],
  )

  const startAudio = useCallback(
    (current: Session) => {
      const track = current.stream.getAudioTracks().find((t) => t.readyState === 'live')
      if (!track) return
      const shared = Boolean(current.video)
      // The other person may stay quiet for minutes once the call has been heard.
      const patience = () => (!current.heard ? 10_000 : shared ? 300_000 : 45_000)
      let silentAt = performance.now() + patience()
      let warned = false
      let issue = ''
      const signal = () => {
        current.heard = true
        silentAt = performance.now() + patience()
        if (warned) setAudioWarning('')
        warned = false
      }
      const sound = meter(current.stream, (value) => {
        if (current !== session.current || current.paused) return
        setLevel(value)
        if (sound.recent() > 0.006) signal()
        else if (!warned && !issue && performance.now() >= silentAt) {
          warned = true
          setAudioWarning(
            !shared
              ? 'No microphone sound detected. Check your input device.'
              : current.heard
                ? 'No meeting sound for 5 minutes. If someone is speaking, check Zoom audio or use visible captions.'
                : 'No meeting sound detected. Check Zoom audio or use visible captions.',
          )
        }
      })
      let stopSpeech: (() => void) | undefined
      current.stopAudio = () => {
        sound.stop()
        stopSpeech?.()
      }
      try {
        stopSpeech = transcribe(track, {
          language: current.language,
          shared,
          onInterim: (text) => {
            if (text) signal()
            setInterim(text)
          },
          onFinal: (text) => {
            signal()
            callbacks.current.onFinal(text, shared ? 'Them' : 'You')
          },
          onError: (message) => audioFailed(current, message),
          onIssue: (message) => {
            if (current !== session.current) return
            issue = message
            warned = false
            setAudioWarning(message)
          },
          speaking: () => sound.recent() > 0.03,
        })
        if (track.readyState === 'live') setHasAudio(true)
      } catch (error) {
        audioFailed(current, error instanceof Error ? error.message : 'Transcription unavailable.')
      }
    },
    [audioFailed],
  )

  // Attach the stream again after a pause. Chrome turns the old picture black and
  // sends a new one for a still page only when a video starts to use the track.
  const showScreen = useCallback(({ video, stream }: Session) => {
    if (!video) return
    video.srcObject = null
    video.srcObject = stream
    void video.play().catch((error) => {
      if (error?.name !== 'AbortError' && stream === session.current?.stream)
        callbacks.current.onError('Screen preview could not start. Share again.')
    })
  }, [])

  const start = useCallback(
    async (source: CaptureSource, language = callbacks.current.language) => {
      stop()
      const id = generation.current
      setStarting(true)
      try {
        const media = await openSource(source)
        // A browser picker may stay open after a session was cancelled or replaced.
        if (generation.current !== id) {
          release(media)
          return false
        }
        const current: Session = { stream: media, language, paused: false }
        session.current = current
        const [video] = media.getVideoTracks()
        if (video) {
          video.onended = () => {
            if (session.current === current) stop()
          }
          const player = document.createElement('video')
          player.muted = true
          player.playsInline = true
          current.video = player
          showScreen(current)
        }
        setStream(media)
        if (source !== 'screen') {
          const [audio] = media.getAudioTracks()
          if (!audio || audio.readyState !== 'live') {
            audioFailed(
              current,
              video
                ? 'No shared audio. Select the Zoom tab and enable “Also share tab audio”.'
                : 'No active microphone was found.',
            )
          } else {
            audio.onended = () => audioFailed(current, 'Audio capture ended.')
            startAudio(current)
          }
        }
        return session.current === current
      } catch (error) {
        if (generation.current === id) {
          stop()
          callbacks.current.onError(captureError(error, source))
        }
        return false
      } finally {
        if (generation.current === id) setStarting(false)
      }
    },
    [audioFailed, showScreen, startAudio, stop],
  )

  const pause = useCallback(() => {
    const current = session.current
    if (!current || current.paused) return
    current.paused = true
    current.stopAudio?.()
    current.stopAudio = undefined
    current.stream.getTracks().forEach((track) => {
      track.enabled = false
    })
    setInterim('')
    setLevel(0)
    setPaused(true)
  }, [])

  const resume = useCallback(() => {
    const current = session.current
    if (!current?.paused) return
    current.paused = false
    current.stream.getTracks().forEach((track) => {
      track.enabled = true
    })
    if (current.stream.getAudioTracks().some((track) => track.readyState === 'live')) setAudioWarning('')
    showScreen(current)
    startAudio(current)
    setPaused(false)
  }, [showScreen, startAudio])

  const getFrame = useCallback(() => {
    const current = session.current
    const video = current?.video
    if (!current || current.paused || !video || video.readyState < 2 || !video.videoWidth) return
    const [track] = current.stream.getVideoTracks()
    if (!track || track.readyState !== 'live' || !track.enabled) return
    // Chrome mutes a tab that has not repainted. Its last picture is still current.
    // A muted window may be minimized instead.
    if (track.muted && track.getSettings().displaySurface !== 'browser') return
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return
    // Bound the encoded payload even for noisy Retina screens.
    let scale = Math.min(1, 1600 / video.videoWidth, 1200 / video.videoHeight)
    for (const quality of [0.84, 0.74, 0.65]) {
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const frame = canvas.toDataURL('image/jpeg', quality)
      if (frame.length < 1_000_000) return frame
      scale *= 0.75
    }
  }, [])

  return {
    start,
    stop,
    pause,
    resume,
    getFrame,
    stream,
    starting,
    paused,
    hasAudio,
    audioWarning,
    level,
    interim,
    active: Boolean(stream),
    hasScreen: Boolean(stream?.getVideoTracks().length),
  }
}
