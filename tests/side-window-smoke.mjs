// Optional real Chrome integration test. Run node tests/side-window-smoke.mjs.
// Synthetic localhost pages only. No external traffic, real screen, or microphone.
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import ts from 'typescript'

const code = ts.transpile(readFileSync(new URL('../src/sideWindow.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.ESNext,
})
const title = 'Thinkly side window test ' + randomUUID()
const browser = await chromium.launch({
  headless: true,
  channel: 'chrome',
  args: ['--screen-info={1440x900}', '--auto-select-tab-capture-source-by-title=' + title],
})
try {
  // A global Playwright viewport override also resizes PiP and popup windows.
  const context = await browser.newContext({ viewport: null })
  await context.route('http://localhost:9998/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/src.js') return route.fulfill({ contentType: 'text/javascript', body: code })
    if (path === '/style.css')
      return route.fulfill({ contentType: 'text/css', body: '.floating{color:rgb(3,4,5)}' })
    if (path === '/tab')
      return route.fulfill({ contentType: 'text/html', body: '<title>' + title + '</title>Test meeting' })
    return route.fulfill({
      contentType: 'text/html',
      body: `
      <html lang="en">
      <link rel="stylesheet" href="/style.css">
      <style>.floating{padding:12px}</style>
      <button id="share">Share test tab</button>
      <button id="floating">Float</button>
      <button id="right">Right</button>
      <script type="module">
        import * as api from '/src.js'
        window.api = api
        window.ended = 0
        document.querySelector('#share').onclick = async () => {
          window.input = await api.getDisplayMediaKeepingFocus({
            video: { displaySurface: 'browser' }, audio: false, selfBrowserSurface: 'exclude'
          })
        }
        for (const button of document.querySelectorAll('#floating,#right')) {
          button.onclick = async () => {
            window.child = await api.openSideWindow(button.id)
            child.onpagehide = () => window.ended++
          }
        }
      </script>`,
    })
  })
  const source = await context.newPage()
  await source.goto('http://localhost:9998/tab')
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  await page.goto('http://localhost:9998')
  await page.locator('#share').click()
  await page.waitForFunction(() => !!window.input)
  await page.waitForTimeout(400)
  assert(
    await page.evaluate(
      () => input.getVideoTracks()[0].getSettings().displaySurface === 'browser' && document.hasFocus(),
    ),
  )
  console.log('Selected the test tab without moving focus away from Thinkly')
  for (const mode of ['floating', 'floating', 'right', 'fallback']) {
    await page.bringToFront()
    if (mode === 'fallback')
      await page.evaluate(() => {
        Object.defineProperty(window, 'documentPictureInPicture', {
          value: {
            requestWindow: async () => {
              throw new Error('unavailable')
            },
          },
        })
      })
    const requested = mode === 'fallback' ? 'floating' : mode
    await page.locator('#' + requested).click()
    await page.waitForFunction(
      () => window.child && !child.closed && child.document.body.className === 'floating',
    )
    await page.waitForFunction(() => child.innerWidth === 406 && Math.abs(child.innerHeight - 640) <= 2)
    const check = await page.evaluate(() => ({
      title: child.document.title,
      pip: child.matchMedia('(display-mode: picture-in-picture)').matches,
      margin: screen.availLeft + screen.availWidth - child.screenX - child.outerWidth,
      padding: child.getComputedStyle(child.document.body).padding,
      color: child.getComputedStyle(child.document.body).color,
      ended: window.ended,
    }))
    assert.equal(check.pip, mode === 'floating')
    assert.equal(check.title, 'Thinkly')
    assert.equal(check.padding, '12px')
    assert.equal(check.color, 'rgb(3, 4, 5)')
    if (!check.pip) assert(Math.abs(check.margin - 16) <= 2)
    assert(await page.evaluate(async (mode) => child === (await api.openSideWindow(mode)), requested))
    await page.evaluate(() => child.close())
    await page.waitForFunction((old) => window.ended === old + 1, check.ended)
    console.log(mode + ' placement, styles, reuse and close passed')
  }
  await page.evaluate(() => input.getTracks().forEach((t) => t.stop()))
} finally {
  await browser.close()
}
