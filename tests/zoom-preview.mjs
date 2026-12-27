// Opt-in, with Thinkly running locally: node tests/zoom-preview.mjs
// Stop before joining Zoom. Never enter a name, accept terms, or send media to a provider.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium, expect } from '@playwright/test'

const port = Number(process.env.PORT || 5173)
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid PORT')
const app = 'http://127.0.0.1:' + port
const zoom = 'https://app.zoom.us'
const title = 'Thinkly Zoom preview ' + randomUUID()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  ignoreDefaultArgs: ['--mute-audio'],
  args: [
    '--disable-audio-output',
    '--use-fake-device-for-media-stream',
    '--screen-info={1440x900}',
    '--autoplay-policy=no-user-gesture-required',
    '--auto-select-tab-capture-source-by-title=' + title,
  ],
})

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: [],
    acceptDownloads: false,
    serviceWorkers: 'block',
  })
  // Apply the hardware denial and speech stub in both tabs and every subframe.
  await context.addInitScript(() => {
    window.hardwareRequests = 0
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => {
        window.hardwareRequests++
        throw new DOMException('Hardware disabled', 'NotAllowedError')
      }
      if (location.hostname !== '127.0.0.1') {
        navigator.mediaDevices.getDisplayMedia = async () => {
          throw new DOMException('Sharing disabled', 'NotAllowedError')
        }
      }
    }
    class SpeechStub {
      start(track) {
        window.sharedAudio = track?.readyState === 'live' && track === window.testInput?.getAudioTracks()[0]
      }
      abort() {
        window.speechStopped = true
      }
    }
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition']) {
      Object.defineProperty(window, key, { value: SpeechStub, configurable: true })
    }
  })

  const source = await context.newPage()
  await source.route(app + '/**', (route) => route.abort())
  await source.goto('https://zoom.us/test', { waitUntil: 'domcontentloaded' })
  assert.match(source.url(), /^https:\/\/(?:[\w-]+\.)*zoom\.(?:us|com)\/(?:[a-z-]+\/)?test\/?(?:[?#]|$)/i)
  await source
    .getByText(/^Join$/)
    .last()
    .click()
  await source
    .getByText(/^Join from (your )?browser$/i)
    .first()
    .click()
  // No further clicks or form interactions in Zoom.
  await source.waitForURL((url) => url.origin === zoom, { waitUntil: 'domcontentloaded' })
  const atPrejoin = async () => {
    if (new URL(source.url()).origin !== zoom) return false
    for (const frame of source.frames()) {
      if (frame === source.mainFrame()) continue
      const ready = await frame
        .evaluate(() => {
          const text = document.body?.innerText || ''
          return (
            /Enter Meeting Info/i.test(text) &&
            (/Your Name/i.test(text) || !!document.querySelector('input[placeholder*="Your Name" i]')) &&
            /^\s*Join\s*$/im.test(text)
          )
        })
        .catch(() => false)
      if (ready) return true
    }
    return false
  }
  await expect.poll(atPrejoin, { timeout: 30_000, message: 'Expected the Zoom pre-join form' }).toBe(true)
  // The unique title restricts auto-selection to the isolated test tab.
  await source.evaluate(
    ({ title, app }) => {
      document.title = title
      new MutationObserver(() => {
        if (document.title !== title) document.title = title
      }).observe(document.head, { subtree: true, childList: true, characterData: true })
      navigator.mediaDevices.setCaptureHandleConfig?.({
        exposeOrigin: true,
        handle: title,
        permittedOrigins: [app],
      })
    },
    { title, app },
  )

  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  let blocked = 0
  await page.route('**/*', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === app && req.method() === 'GET') {
      if (url.pathname === '/api/status')
        return route.fulfill({ json: { version: 2, providers: [], native: false } })
      if (!url.pathname.startsWith('/api/')) return route.continue()
    }
    blocked++
    return route.abort()
  })
  await page.addInitScript(
    ({ title, zoom }) => {
      const share = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getDisplayMedia = async (options) => {
        const stream = await share(options).catch((e) => {
          window.captureError = e.name
          throw e
        })
        const [video] = stream.getVideoTracks()
        const handle = video?.getCaptureHandle?.()
        window.captureCheck = {
          surface: video?.getSettings().displaySurface,
          origin: handle?.origin === zoom,
          title: handle?.handle === title,
          audio: stream.getAudioTracks().length,
        }
        if (
          video?.getSettings().displaySurface !== 'browser' ||
          (handle && (handle.origin !== zoom || handle.handle !== title))
        ) {
          stream.getTracks().forEach((track) => track.stop())
          throw new Error('Expected the isolated Zoom test tab')
        }
        window.testInput = stream
        return stream
      }
    },
    { title, zoom },
  )
  await page.goto(app)
  await page.bringToFront()
  const toolbar = page.getByRole('region', { name: 'Thinkly toolbar' })
  await toolbar.getByRole('button', { name: 'Start live session' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /Meeting tab with audio/ }).click()
  for (const name of [/Auto-answer questions/, /Float answers over the call/]) {
    const toggle = dialog.getByRole('switch', { name })
    if ((await toggle.getAttribute('aria-checked')) === 'true') await toggle.click()
  }
  assert.equal(context.pages().length, 2)
  assert.equal(await source.title(), title)
  await dialog.getByRole('button', { name: 'Choose screen' }).click()
  await page
    .waitForFunction(() => window.sharedAudio && window.testInput.active)
    .catch(async (err) => {
      console.log(
        await page.evaluate(() => ({
          check: window.captureCheck,
          err: window.captureError,
          warning: document.querySelector('.warning, .listen.warn')?.textContent,
        })),
      )
      throw err
    })
  await toolbar.getByRole('button', { name: 'More options' }).click()
  await page.getByRole('button', { name: 'View shared screen' }).click()
  await dialog.getByRole('img', { name: 'Current shared screen' }).waitFor()
  // Check decoded contrast entirely in memory. Never save or print a frame.
  await page.waitForFunction(() => {
    const image = document.querySelector('dialog img.screenPreview')
    if (
      !image?.complete ||
      image.naturalWidth < 320 ||
      image.naturalHeight < 180 ||
      !image.src.startsWith('data:image/jpeg;base64,')
    )
      return false
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 36
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, 64, 36)
    const green = ctx.getImageData(0, 0, 64, 36).data.filter((_, i) => i % 4 === 1)
    return (
      Math.max(...green) - Math.min(...green) > 25 &&
      window.testInput.getTracks().every((t) => t.readyState === 'live' && t.enabled)
    )
  })
  // Chrome may omit capture handles in an incognito context. Compare the
  // decoded preview with the real test tab in memory, even when one is present.
  const reference = await source.screenshot({ type: 'png', timeout: 8000 })
  const meanError = await page.evaluate(async (encoded) => {
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 60
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    function pixels(input) {
      ctx.drawImage(input, 0, 0, 96, 60)
      return ctx.getImageData(0, 0, 96, 60).data
    }
    const png = new Blob([Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))], { type: 'image/png' })
    const baseline = pixels(await createImageBitmap(png))
    const preview = pixels(document.querySelector('dialog img.screenPreview'))
    return baseline.reduce((sum, x, i) => sum + Math.abs(x - preview[i]), 0) / baseline.length
  }, reference.toString('base64'))
  assert(meanError < 12, 'Zoom preview did not match the selected tab. Mean pixel difference ' + meanError)
  assert(await atPrejoin(), 'Zoom must remain at the pre-join form')
  await dialog.getByTitle('Close', { exact: true }).click()
  await toolbar.getByRole('button', { name: 'End session' }).click()
  await page.waitForFunction(
    () => window.speechStopped && window.testInput.getTracks().every((t) => t.readyState === 'ended'),
  )
  assert.equal(await page.evaluate(() => window.hardwareRequests), 0)
  assert.equal(blocked, 0, 'Thinkly attempted an unexpected request')
  console.log(
    'Zoom pre-join tab verified. Preview decoded, shared audio reached the speech stub, and both tracks stopped.',
  )
} finally {
  await browser.close()
}
