import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({ launchOptions: { args: ['--screen-info={1528x900}'] } })

type TestWindow = Window &
  typeof globalThis & {
    noticeTab: { stream: MediaStream; speak: (text: string) => void }
    documentPictureInPicture?: { window: Window | null }
  }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const insights = (page: Page) => page.getByRole('region', { name: 'Live Insights' })

async function share(page: Page, source: 'meeting' | 'denied' | 'silent' = 'meeting', float = false) {
  const available = source !== 'silent'
  await page.route('**/api/**', (route) =>
    route.request().url().endsWith('/status')
      ? route.fulfill({
          json: {
            version: 2,
            providers: [{ id: 'codex', name: 'ChatGPT', available, detail: 'Fixture' }],
            native: false,
          },
        })
      : route.abort(),
  )
  await page.addInitScript((source) => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new Error('No physical media devices in this test')
    }
    navigator.mediaDevices.getDisplayMedia = async () => {
      if (source === 'denied') throw new DOMException('Denied by fixture', 'NotAllowedError')
      const canvas = document.createElement('canvas')
      const stream = canvas.captureStream(1)
      canvas.getContext('2d')!.fillRect(0, 0, 64, 64)
      if (source === 'meeting') {
        const [audio] = new AudioContext().createMediaStreamDestination().stream.getAudioTracks()
        stream.addTrack(audio)
      }
      let active: Recognition | undefined
      class Recognition {
        onresult!: (event: unknown) => void
        start(track: MediaStreamTrack) {
          if (track !== stream.getAudioTracks()[0]) throw new Error('Wrong audio source')
          active = this
        }
        abort() {
          active = undefined
        }
      }
      const speak = (transcript: string) =>
        active!.onresult({ results: [Object.assign([{ transcript }], { isFinal: true })] })
      Object.assign(window, {
        SpeechRecognition: Recognition,
        webkitSpeechRecognition: Recognition,
        noticeTab: { stream, speak },
      })
      return stream
    }
  }, source)
  const status = page.waitForResponse('**/api/status')
  await page.goto('/')
  await status
  await page.evaluate(() => document.fonts.ready)
  await button(page, 'Start live session').click()
  if (!float) await page.getByRole('switch', { name: 'Float answers over the call' }).click()
  await button(page, 'Choose screen').click()
  if (source !== 'denied') await expect(button(page, 'End session')).toBeVisible()
  if (source === 'meeting') await expect(page.getByTitle('Listening', { exact: true })).toBeVisible()
}

// Check the initial layout before a click can scroll an obscured target into view.
async function fullyExposed(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 0.98 })
  expect(
    await target.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return [0.1, 0.5, 0.9].every((y) =>
        el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + y * box.height)),
      )
    }),
  ).toBe(true)
}

test('losing tab audio immediately before video leaves an accurate end notice', async ({ page }) => {
  await share(page)
  await page.evaluate(() => {
    const { stream } = (window as TestWindow).noticeTab
    for (const track of [stream.getAudioTracks()[0], stream.getVideoTracks()[0]]) {
      track.stop()
      // Manually stopped tracks do not fire the source-ended event by themselves.
      track.dispatchEvent(new Event('ended'))
    }
  })
  await expect(button(page, 'Start live session')).toBeVisible()
  const notice = page.locator('.toast')
  await expect(notice).toContainText('Thinkly is no longer listening')
  await expect(notice).toContainText('Press Start to share again')
  await expect(notice).not.toContainText('Screen sharing is still on')
})

test('the permission error is visible above the sticky setup footer at 1528×470', async ({ page }) => {
  await page.setViewportSize({ width: 1528, height: 470 })
  await share(page, 'denied')
  const alert = page.getByRole('dialog').getByRole('alert')
  await expect(alert).toContainText('Sharing was cancelled or blocked')
  await fullyExposed(alert)
  await expect(button(page, 'Choose screen')).toBeEnabled()
})

test('all four actions fit below three lines of speech at 1528×470', async ({ page }) => {
  await page.setViewportSize({ width: 1528, height: 470 })
  await share(page)
  await page.evaluate(() =>
    (window as TestWindow).noticeTab.speak(
      'The next slide shows the project timeline and the details of our weekly planning meetings. '.repeat(
        3,
      ),
    ),
  )
  const panel = insights(page)
  await expect(panel.locator('.heard')).toContainText('project timeline')
  const actions = panel.locator('.suggestions li button')
  await expect(actions).toHaveCount(4)
  await expect(actions.last()).toHaveAccessibleName('Suggest follow-up questions')
  for (const action of await actions.all()) await fullyExposed(action)
  await button(page, 'End session').click()
})

test('offline coaching and missing audio have separate, non-repeated instructions', async ({ page }) => {
  await share(page, 'silent')
  const warning = insights(page).getByRole('status')
  await expect(warning).toContainText('ChatGPT is not connected')
  await expect(warning).toContainText(/Reconnecting…\s+No audio\. Select the Zoom tab/)
  await expect(warning).not.toContainText('No shared audio.')
  await button(page, 'End session').click()
})

for (const [width, height, layout] of [
  [320, 640, 'split'],
  [406, 640, 'split'],
  [850, 700, 'compact'],
  [406, 640, 'floating'],
] as const) {
  // Playwright's default 1280×720 viewport would override Chrome's PiP size.
  // Size only the opener and let Chrome honor the requested floating window.
  const floating = layout === 'floating'
  const check = floating ? test.extend({ viewport: null }) : test
  check(
    `storage notice leaves the question box usable in ${layout} at ${width}×${height}`,
    async ({ page }) => {
      await page.setViewportSize(floating ? { width: 1440, height: 900 } : { width, height })
      await share(page, 'meeting', floating)
      if (layout === 'compact') {
        await button(page, 'More options').click()
        await page.getByRole('switch', { name: 'Compact view' }).click()
      }
      if (floating) await expect(button(page, 'Bring back')).toBeVisible()
      await button(page, 'Ask AI').click()
      await page.evaluate(() => {
        const original = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith('thinkly.active.')) throw new DOMException('Full', 'QuotaExceededError')
          original.call(this, key, value)
        }
        ;(window as TestWindow).noticeTab.speak('The project timeline is on the screen.')
      })
      await expect
        .poll(() =>
          page.evaluate(
            ({ floating, height }) => {
              const view = floating ? (window as TestWindow).documentPictureInPicture?.window : window
              if (!view) return null
              const doc = view.document
              const toast = doc.querySelector('.toast')
              if (!toast?.textContent?.includes('Storage is full')) return null
              const notice = toast.getBoundingClientRect()
              const exposed = ['textarea', '[title="Send question"]', '[title="Close question"]'].map(
                (selector) => {
                  const control = doc.querySelector('.composer ' + selector)
                  if (!control) return false
                  const box = control.getBoundingClientRect()
                  const center = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
                  return control.contains(center) && (box.top >= notice.bottom || box.bottom <= notice.top)
                },
              )
              return {
                width: view.innerWidth,
                // Native PiP window decoration can round the content height by a pixel.
                heightFits: Math.abs(view.innerHeight - height) <= (floating ? 2 : 0),
                exposed,
                wide: notice.width > Math.min(350, view.innerWidth * 0.7),
              }
            },
            { floating, height },
          ),
        )
        .toEqual({ width, heightFits: true, exposed: [true, true, true], wide: true })
      await button(page, 'Dismiss').click()
      await button(page, 'End session').click()
    },
  )
}
