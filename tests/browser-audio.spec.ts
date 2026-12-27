import { test, expect } from '@playwright/test'

type TestWindow = Window &
  typeof globalThis & {
    sample: { stream: MediaStream; languages: string[]; interim: () => void }
  }

test('a silent meeting tab keeps Thai speech through pause and clears its warning on speech', async ({
  page,
}) => {
  await page.clock.install()
  await page.route('**/api/**', (route) =>
    route.request().url().endsWith('/status')
      ? route.fulfill({
          json: {
            version: 2,
            providers: [{ id: 'codex', name: 'ChatGPT', available: true, detail: '' }],
            native: false,
          },
        })
      : route.abort(),
  )
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new Error('Unexpected device request')
    }
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      if (!options?.audio || !options.video) throw new Error('Expected tab video and audio')
      const canvas = document.createElement('canvas')
      canvas.getContext('2d')!.fillRect(0, 0, 32, 32)
      const stream = canvas.captureStream(1)
      const [audio] = new AudioContext().createMediaStreamDestination().stream.getAudioTracks()
      stream.addTrack(audio)
      const languages: string[] = []
      let active: Recognition | undefined
      class Recognition {
        lang = ''
        onresult!: (event: unknown) => void
        start(track: MediaStreamTrack) {
          if (track !== audio) throw new Error('Expected the selected tab track')
          languages.push(this.lang)
          active = this
        }
        abort() {
          active = undefined
        }
      }
      const interim = () =>
        active?.onresult({ results: [Object.assign([{ transcript: 'ช่วยแนะนำตัว' }], { isFinal: false })] })
      Object.assign(window, {
        SpeechRecognition: Recognition,
        webkitSpeechRecognition: Recognition,
        sample: { stream, languages, interim },
      })
      return stream
    }
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const state = () =>
    page.evaluate(() => {
      const { stream, languages } = (window as TestWindow).sample
      return {
        languages,
        tracks: stream.getTracks().map((track) => (track.enabled ? track.readyState : 'paused')),
      }
    })
  await button('Start live session').click()
  await page.getByLabel('Spoken language').selectOption('th-TH')
  await page.getByRole('switch', { name: 'Float answers over the call' }).click()
  await button('Choose screen').click()
  await expect(page.getByTitle('Listening', { exact: true })).toBeVisible()
  expect(await state()).toEqual({ languages: ['th-TH'], tracks: ['live', 'live'] })
  await button('Pause').click()
  expect((await state()).tracks).toEqual(['paused', 'paused'])
  await button('Resume').click()
  expect(await state()).toEqual({ languages: ['th-TH', 'th-TH'], tracks: ['live', 'live'] })

  const insights = page.getByRole('region', { name: 'Live Insights' })
  const warning = insights.getByRole('status')
  await page.clock.fastForward(8000)
  await expect(warning).toBeHidden()
  await page.clock.fastForward(2200)
  await expect(warning).toContainText('No meeting sound detected')
  await page.evaluate(() => (window as TestWindow).sample.interim())
  await expect(insights).toContainText('ช่วยแนะนำตัว')
  await expect(warning).toBeHidden()
  await button('End session').click()
  expect((await state()).tracks).toEqual(['ended', 'ended'])
})
