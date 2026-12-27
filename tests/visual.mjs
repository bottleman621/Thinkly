import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
const b = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await b.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://127.0.0.1:' + (process.env.PORT || 5173), { waitUntil: 'networkidle' })
  for (const [width, height] of [
    [1528, 470],
    [1440, 900],
    [1280, 800],
    [1024, 768],
    [850, 650],
    [390, 844],
    [320, 700],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(120)
    const measurements = await page.evaluate(() =>
      [...document.querySelectorAll('.glass')].map((e) => {
        const { x, y, width, height } = e.getBoundingClientRect()
        return [x, y, width, height, e.scrollWidth - e.clientWidth].map(Math.round)
      }),
    )
    console.log(width, measurements)
    await page.screenshot({ path: '/private/tmp/thinkly-' + width + '.png', fullPage: true })
    if (width === 1528) {
      const expected = [
        [671, 20, 596, 50],
        [16, 89, 496, 221],
        [536, 89, 867, 184],
      ]
      for (const [index, row] of measurements.entries()) {
        for (const [n, target] of expected[index].entries()) {
          if (Math.abs(target - row[n]) > (n === 3 ? 3 : 2))
            errors.push(
              'Reference ' + index + ' dimension ' + n + ' was ' + row[n] + ', expected ' + target,
            )
        }
      }
    }
    if (measurements.some(([x, , w, , overflow]) => x < 0 || w + x > width + 1 || overflow > 1))
      errors.push('Horizontal overflow ' + width)
  }
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.getByTitle('More options').click()
  await page.screenshot({ path: '/private/tmp/thinkly-menu.png' })
  await page.getByTitle('More options').click()
  await page.getByTitle('Toggle summary').click()
  await page.getByTitle('Ask AI').click()
  await page.screenshot({ path: '/private/tmp/thinkly-summary.png' })
  await page.getByTitle('Close question').click()
  await page.getByRole('button', { name: 'Start live session' }).click()
  await page.screenshot({ path: '/private/tmp/thinkly-start.png' })
  await page.keyboard.press('Escape')
  await page.getByTitle('More options').click()
  await page.getByRole('switch', { name: 'Compact view' }).click()
  await page.screenshot({ path: '/private/tmp/thinkly-compact.png' })
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
