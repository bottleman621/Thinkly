// Isolated Chrome profile with a single named test tab. No user profile, mic,
// camera, or monitor. The only audio sent to the browser's speech service is TTS.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const question = 'Can you explain why you chose this particular approach to the project?'
export function synthesize(phrase = question) {
  const dir = mkdtempSync(join(tmpdir(), 'thinkly-speech-'))
  try {
    const aiff = join(dir, 'sample.aiff')
    const wave = join(dir, 'sample.wav')
    execFileSync('/usr/bin/say', ['-v', 'Samantha', '-o', aiff, phrase])
    execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', aiff, wave])
    const bytes = readFileSync(wave)
    assert(bytes.length > 32_000, 'macOS did not generate a speech sample')
    return bytes
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function virtualMeeting(test) {
  const wave = synthesize()
  const title = 'Thinkly test tab ' + randomUUID()
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    // --mute-audio zeros the tab's samples. Disable physical output instead.
    ignoreDefaultArgs: ['--mute-audio'],
    args: [
      '--disable-audio-output',
      '--screen-info={1440x900}',
      '--autoplay-policy=no-user-gesture-required',
      '--auto-select-tab-capture-source-by-title=' + title,
    ],
  })
  try {
    // Preserve Chrome's real floating-window dimensions on the synthetic display.
    const context = await browser.newContext({ viewport: null })
    const source = await context.newPage()
    await source.route('http://localhost:9998/**', (route) =>
      route.request().url().endsWith('.wav')
        ? route.fulfill({ contentType: 'audio/wav', body: wave })
        : route.fulfill({
            contentType: 'text/html',
            body: `
        <title>${title}</title>
        <body style="background:#20242f;color:white;font:36px Arial;padding:100px">
        <p>Practice interview</p>
        <h2>My flashcard project</h2>
        <p>I chose spaced repetition so learners could review difficult words more often.</p>
        <p>With a fixed schedule, they spent too long on words they already knew.</p>
        </body>`,
          }),
    )
    await source.goto('http://localhost:9998/virtual-meeting')
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    // Fail closed if the browser offers anything besides the virtual browser tab.
    await page.addInitScript(() => {
      const share = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getDisplayMedia = async (options) => {
        const input = await share(options)
        if (input.getVideoTracks()[0]?.getSettings().displaySurface !== 'browser') {
          input.getTracks().forEach((track) => track.stop())
          throw new Error('Expected only the synthetic tab')
        }
        window.testInput = input
        return input
      }
      window.micRequests = 0
      navigator.mediaDevices.getUserMedia = async () => {
        window.micRequests++
        throw new Error('Unexpected microphone request')
      }
    })
    const speak = async () => {
      // Give Chrome time to initialize recognition before the first word.
      await page.waitForTimeout(1200)
      return source.evaluate(async () => {
        const player = new Audio('/question.wav')
        await player.play()
        return Date.now() + player.duration * 1000
      })
    }
    await test({ page, source, speak })
    assert.equal(await page.evaluate(() => micRequests), 0)
  } finally {
    await browser.close()
  }
}

// Two WebRTC peers inside the source tab. Runs in the browser.
async function connect({ samples, slides }) {
  // Only the receiver is rendered or audible. There is no direct route from
  // the generated content to the app's audio or screen capture hooks.
  const caller = new RTCPeerConnection({ iceServers: [] })
  const receiver = new RTCPeerConnection({ iceServers: [] })
  const audio = new AudioContext()
  await audio.resume()
  const dest = audio.createMediaStreamDestination()
  const voices = await Promise.all(
    samples.map((s) => audio.decodeAudioData(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer)),
  )
  const slide = document.createElement('canvas')
  slide.width = 960
  slide.height = 540
  const ctx = slide.getContext('2d')
  const stream = slide.captureStream(8)
  stream.addTrack(dest.stream.getAudioTracks()[0])
  const video = document.createElement('video')
  video.autoplay = true
  video.playsInline = true
  document.body.style.cssText = 'margin:0;background:black'
  video.style.cssText = 'width:100vw;height:100vh;display:block;object-fit:contain'
  document.body.replaceChildren(video)
  let current = 0
  const draw = () => {
    const { color, lines } = slides[current]
    ctx.fillStyle = `rgb(${color})`
    ctx.fillRect(0, 0, 960, 540)
    ctx.font = 'bold 68px Arial'
    ctx.fillStyle = '#b5c9ff'
    ctx.fillText(lines[0], 90, 218)
    ctx.fillStyle = 'white'
    ctx.fillText(lines[1] ?? '', 90, 335)
  }
  draw()
  const interval = setInterval(draw, 130)
  receiver.ontrack = ({ streams }) => {
    if (!video.srcObject) video.srcObject = streams[0]
  }
  for (const track of stream.getTracks()) caller.addTrack(track, stream)
  async function exchange(from, to) {
    await from.setLocalDescription()
    if (from.iceGatheringState !== 'complete') {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('ICE timeout')), 6000)
        from.onicegatheringstatechange = () => {
          if (from.iceGatheringState === 'complete') {
            clearTimeout(timeout)
            resolve()
          }
        }
      })
    }
    await to.setRemoteDescription(from.localDescription)
  }
  await exchange(caller, receiver)
  await exchange(receiver, caller)
  window.call = {
    ready: () => video.readyState >= 3 && !video.paused && video.videoWidth > 0,
    show: (i) => {
      current = i
      draw()
    },
    async say(i) {
      const speaker = audio.createBufferSource()
      speaker.buffer = voices[i]
      speaker.connect(dest)
      const ended = new Promise((resolve) => {
        speaker.onended = () => resolve(Date.now())
      })
      speaker.start()
      return ended
    },
    async close() {
      const stats = Array.from((await receiver.getStats()).values())
        .filter((s) => s.type === 'inbound-rtp')
        .map(({ kind, packetsReceived, framesDecoded, totalAudioEnergy }) => ({
          kind,
          packetsReceived,
          framesDecoded,
          totalAudioEnergy,
        }))
      clearInterval(interval)
      for (const track of stream.getTracks()) track.stop()
      caller.close()
      receiver.close()
      await audio.close()
      return stats
    },
  }
}

/** Start a call in the source tab. `say` resolves when a phrase has been spoken. */
export async function joinCall(source, phrases, slides) {
  const samples = phrases.map((phrase) => synthesize(phrase).toString('base64'))
  await source.evaluate(connect, { samples, slides })
  await source.waitForFunction(() => window.call.ready(), null, { timeout: 10000 })
  return {
    say: (i) => source.evaluate((i) => window.call.say(i), i),
    show: (i) => source.evaluate((i) => window.call.show(i), i),
    close: () => source.evaluate(() => window.call.close()),
  }
}

/** Press "Choose screen" in the open start dialog and wait until Thinkly listens. */
export async function shareMeeting(page) {
  const dialog = page.getByRole('dialog')
  const choose = dialog.getByRole('button', { name: 'Choose screen' })
  const refused = dialog.getByRole('alert')
  const listening = page.getByTitle('Listening', { exact: true })
  try {
    await choose.click()
    await listening.or(refused).first().waitFor({ timeout: 20000 })
    // Chrome's automatic tab choice can miss on a busy Mac. A person would choose again.
    if (await refused.isVisible()) {
      console.log('Chrome did not share the test tab. Choosing it again.')
      await choose.click()
    }
    await listening.waitFor({ timeout: 20000 })
  } catch (error) {
    console.log((await page.locator('body').innerText()).slice(0, 1100))
    throw error
  }
}
