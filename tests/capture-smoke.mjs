// Optional macOS integration test. Run "node tests/capture-smoke.mjs".
// Chrome and its speech service required. No real Zoom or AI account.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { build } from 'vite'
import { synthesize, virtualMeeting } from './virtual-meeting.mjs'

// Bundle only the actual hook and question detector. Keep sessions and provider
// credentials out of this test and avoid opening any local ports.
const entry = resolve('src/virtual-capture-smoke.tsx')
const bundle = await build({
  configFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'capture-smoke',
      resolveId: (id) => (id === entry ? id : null),
      load(id) {
        if (id === entry)
          return `
        import React from 'react'
        import { createRoot } from 'react-dom/client'
        import { useCapture } from './useCapture.ts'
        import { detectQuestion } from './coach.ts'
        window.lines = []
        window.errors = []
        function Test() {
          window.api = useCapture({
            language: 'en-US',
            onFinal: (text, speaker) => lines.push({text, speaker, question: detectQuestion(text), time: Date.now()}),
            onError: error => errors.push(error),
          })
          return null
        }
        createRoot(document.body).render(React.createElement(Test))
      `
      },
    },
  ],
  build: { write: false, rollupOptions: { input: entry } },
})

await virtualMeeting(async ({ page, speak, source }) => {
  await page.route('http://localhost:9998/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body>test</body>' }),
  )
  await page.goto('http://localhost:9998')
  await page.addScriptTag({ type: 'module', content: bundle.output[0].code })
  await page.waitForFunction(() => !!window.api)
  assert.equal(await page.evaluate(() => api.start('tab')), true)
  await page.waitForFunction(() => api.hasScreen && !!api.getFrame())
  const frame = await page.evaluate(() => api.getFrame())
  assert(frame.length < 1_000_000 && frame.startsWith('data:image/jpeg;base64,/9j/'))
  console.log('Captured synthetic screen frame in ' + frame.length + ' characters')
  const speechEnd = await speak()
  await page.waitForFunction(() => lines.length || errors.length, null, { timeout: 15_000 })
  const { transcript, warnings } = await page.evaluate(() => ({
    transcript: lines,
    warnings: errors,
  }))
  assert.deepEqual(warnings, [])
  assert.equal(transcript[0].speaker, 'Them')
  assert.match(transcript[0].question || '', /explain.*approach.*project/i)
  console.log(
    'Detected',
    transcript[0].question,
    Math.round(transcript[0].time - speechEnd),
    'ms after speech',
  )

  await page.evaluate(() => api.pause())
  await page.waitForFunction(() => api.paused)
  assert(await page.evaluate(() => !api.getFrame() && testInput.getTracks().every((t) => !t.enabled)))
  await page.evaluate(() => api.resume())
  await page.waitForFunction(() => !api.paused && !!api.getFrame())
  await page.evaluate(() => api.stop())
  await page.waitForFunction(() => !api.active)
  assert(
    await page.evaluate(
      () => !api.getFrame() && testInput.getTracks().every((t) => t.readyState === 'ended'),
    ),
  )
  console.log('Pause, resume and track release passed')

  // Ask Chrome for video only to simulate the picker with tab audio unchecked.
  await page.bringToFront()
  const started = await page.evaluate(async () => {
    const share = navigator.mediaDevices.getDisplayMedia
    navigator.mediaDevices.getDisplayMedia = (opts) => share({ ...opts, audio: false })
    return api.start('tab')
  })
  assert(started, await page.evaluate(() => errors.join(' ')))
  await page.waitForFunction(() => api.hasScreen && !api.hasAudio && !!api.getFrame())
  assert(await page.evaluate(() => errors.at(-1).includes('No shared audio')))
  await source.close()
  await page.waitForFunction(() => !api.active)
  console.log('Missing audio and stop-sharing checks passed')

  // Exercise microphone practice with generated PCM, without granting the
  // browser hardware access. Use the production recognizer for this track.
  const sample = synthesize('Can you explain how binary search works?').toString('base64')
  await page.evaluate(async (encoded) => {
    window.practice = new AudioContext()
    await practice.resume()
    window.practiceStream = practice.createMediaStreamDestination()
    window.voice = practice.createBufferSource()
    voice.buffer = await practice.decodeAudioData(
      Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)).buffer,
    )
    voice.connect(practiceStream)
    navigator.mediaDevices.getUserMedia = async (opts) => {
      if (opts.video || !opts.audio) throw Error('Expected only a practice microphone')
      return practiceStream.stream
    }
    window.lines = []
    window.errors = []
    if (!(await api.start('mic', 'en-US'))) throw Error('Practice did not start')
  }, sample)
  await page.waitForFunction(() => api.active && api.hasAudio && !api.hasScreen)
  await page.waitForTimeout(1200)
  await page.evaluate(() => voice.start())
  await page.waitForFunction(() => lines.length || errors.length, null, { timeout: 15000 })
  const practice = await page.evaluate(() => ({ lines, errors }))
  assert.deepEqual(practice.errors, [])
  assert.equal(practice.lines[0]?.speaker, 'You')
  assert.match(practice.lines[0]?.question || '', /binary search/i)
  await page.evaluate(async () => {
    api.stop()
    await window.practice.close()
  })
  assert(await page.evaluate(() => practiceStream.stream.getAudioTracks()[0].readyState === 'ended'))
  console.log('Practice mode recognized a generated mic track and released it.')
})
