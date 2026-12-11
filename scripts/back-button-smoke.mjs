/**
 * Verify Select/Queue back → Watch at 390px and save screenshots.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.WT_BASE || 'http://localhost:5173'
const ROOM = `back-${Date.now().toString(36)}`
const OUT = path.resolve('screenshots')

fs.mkdirSync(OUT, { recursive: true })

async function join(page) {
  await page.goto(`${BASE}/r/${ROOM}`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /Join the room/i }).click()
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  const mk = async () => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      permissions: ['camera', 'microphone'],
    })
    await ctx.grantPermissions(['camera', 'microphone'], { origin: BASE })
    return { ctx, page: await ctx.newPage() }
  }
  const hostBag = await mk()
  const guestBag = await mk()
  const host = hostBag.page

  await join(host)
  await host.waitForTimeout(2000)
  await join(guestBag.page)
  await host.waitForTimeout(3500)

  await host.getByRole('button', { name: /Find something to watch/i }).click()
  await host.waitForTimeout(500)

  const selectBack = host.getByRole('button', { name: /Back to watch screen/i })
  if (!(await selectBack.isVisible())) {
    await host.screenshot({ path: path.join(OUT, 'debug-select-missing.png') })
    throw new Error('Select back button missing')
  }
  await host.screenshot({ path: path.join(OUT, 'select-back-390.png'), fullPage: false })

  // Draft: type before leaving
  await host.getByPlaceholder(/Search songs/i).fill('lofi draft')

  await selectBack.click()
  await host.waitForTimeout(500)
  if (!(await host.getByRole('button', { name: /Leave/i }).isVisible())) {
    throw new Error('Did not return to Watch from Select')
  }

  // Reopen select — draft should remain
  await host.getByRole('button', { name: /Find something to watch/i }).click()
  await host.waitForTimeout(400)
  const draftValue = await host.getByPlaceholder(/Search songs/i).inputValue()
  const draftOk = draftValue === 'lofi draft'
  await host.screenshot({ path: path.join(OUT, 'select-draft-390.png'), fullPage: false })

  // Select → Queue via Next control, then back to Watch
  await host.getByRole('button', { name: /Next in queue/i }).click()
  await host.waitForTimeout(500)
  const queueBack = host.getByRole('button', { name: /Back to watch screen/i })
  if (!(await queueBack.isVisible())) {
    await host.screenshot({ path: path.join(OUT, 'debug-queue-missing.png') })
    throw new Error('Queue back button missing')
  }
  await host.screenshot({ path: path.join(OUT, 'queue-back-390.png'), fullPage: false })
  await queueBack.click()
  await host.waitForTimeout(400)
  if (!(await host.getByRole('button', { name: /Leave/i }).isVisible())) {
    throw new Error('Did not return to Watch from Queue')
  }

  console.log(
    JSON.stringify(
      {
        selectBack: true,
        queueBack: true,
        draftOk,
        screenshots: [
          'screenshots/select-back-390.png',
          'screenshots/select-draft-390.png',
          'screenshots/queue-back-390.png',
        ],
      },
      null,
      2,
    ),
  )

  await browser.close()
  process.exit(draftOk ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
