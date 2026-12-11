/**
 * Lyrics UI smoke at 390px + Stitch reference screenshot.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.WT_BASE || 'http://localhost:5173'
const ROOM = `lyr-${Date.now().toString(36)}`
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
    return ctx.newPage()
  }
  const host = await mk()
  const guest = await mk()
  await join(host)
  await host.waitForTimeout(2000)
  await join(guest)
  await host.waitForTimeout(3000)

  await host.getByRole('button', { name: /Find something to watch/i }).click()
  await host.getByPlaceholder(/Search songs/i).fill('YOASOBI 夜に駆ける')
  await host.keyboard.press('Enter')
  await host.waitForTimeout(3000)
  const play = host.getByRole('button', { name: /^Play$/i }).first()
  if (await play.isVisible().catch(() => false)) await play.click()
  else await host.locator('article button').first().click()
  await host.waitForTimeout(4000)

  // Open lyrics via title
  await host.getByRole('button', { name: /Open lyrics/i }).click()
  await host.waitForTimeout(5000)
  await host.screenshot({ path: path.join(OUT, 'lyrics-390.png'), fullPage: false })

  const body = await host.locator('body').innerText()
  const hasToggle = body.includes('Both') && body.includes('Original') && body.includes('English')
  const emptyOrReady = body.includes('Lyrics not found') || body.includes('Loading') || hasToggle
  // Mode switch
  if (hasToggle) {
    await host.getByRole('button', { name: /^Original$/i }).click()
    await host.waitForTimeout(300)
    await host.getByRole('button', { name: /^Both$/i }).click()
  }

  // Stitch reference
  const stitch = path.resolve(
    'docs/stitch_watch_together_mobile_app/stitch_watch_together_mobile_app/listening_with_lyrics/code.html',
  )
  if (fs.existsSync(stitch)) {
    const ref = await mk()
    await ref.goto('file:///' + stitch.replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' })
    await ref.setViewportSize({ width: 390, height: 844 })
    await ref.screenshot({ path: path.join(OUT, 'lyrics-stitch-ref-390.png'), fullPage: false })
  }

  // Queue Lyrics button
  await host.getByRole('button', { name: /Back to watch screen|Open lyrics/i }).first().click().catch(() => {})
  // header back is title button
  await host.locator('header button').first().click().catch(() => {})
  await host.waitForTimeout(500)
  await host.getByRole('button', { name: /Up next/i }).click().catch(async () => {
    await host.getByText('Up next').click()
  })
  await host.waitForTimeout(500)
  const queueLyrics = host.getByRole('button', { name: /^Lyrics$/i })
  const queueLyricsOk = await queueLyrics.isVisible().catch(() => false)
  if (queueLyricsOk) {
    await queueLyrics.click()
    await host.waitForTimeout(800)
    await host.screenshot({ path: path.join(OUT, 'lyrics-from-queue-390.png'), fullPage: false })
  }

  console.log(
    JSON.stringify(
      {
        hasToggle,
        emptyOrReady,
        queueLyricsOk,
        screenshots: [
          'screenshots/lyrics-390.png',
          'screenshots/lyrics-stitch-ref-390.png',
          'screenshots/lyrics-from-queue-390.png',
        ],
      },
      null,
      2,
    ),
  )

  await browser.close()
  void guest
  process.exit(hasToggle || emptyOrReady ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
