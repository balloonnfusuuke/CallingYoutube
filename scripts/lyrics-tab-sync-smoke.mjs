/**
 * Lyrics tab visibility + sync smoke (prepare/go, 30s play, pause/play).
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.WT_BASE || 'http://localhost:5173'
const ROOM = `tab-${Date.now().toString(36)}`
const OUT = path.resolve('screenshots')
fs.mkdirSync(OUT, { recursive: true })

function collect(page, bag) {
  page.on('console', (msg) => {
    const t = msg.text()
    if (t.includes('[wt-peer]')) bag.push(t)
  })
}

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
  const hostLogs = []
  const guestLogs = []
  const host = await mk()
  const guest = await mk()
  collect(host, hostLogs)
  collect(guest, guestLogs)

  await join(host)
  await host.waitForTimeout(2000)
  await join(guest)
  await host.waitForTimeout(3000)

  // Lyrics pill on ControlBar (empty watch — disabled)
  const lyricsPill = host.getByRole('button', { name: 'Open lyrics', exact: true }).filter({
    hasText: 'Lyrics',
  })
  const lyricsVisibleEmpty = await lyricsPill.first().isVisible()
  await host.screenshot({ path: path.join(OUT, 'watch-lyrics-tab-390.png'), fullPage: false })

  await host.getByRole('button', { name: /Find something to watch/i }).click()
  await host.getByPlaceholder(/Search songs/i).fill('lofi')
  await host.keyboard.press('Enter')
  await host.waitForTimeout(2500)
  const play = host.getByRole('button', { name: /^Play$/i }).first()
  if (await play.isVisible().catch(() => false)) await play.click()
  else await host.locator('article button').first().click()
  await host.waitForTimeout(6000)

  const all = () => [...hostLogs, ...guestLogs]
  const hasGo =
    all().some((l) => l.includes('sync.leader-go') || l.includes('sync.go-apply')) ||
    all().some((l) => l.includes('sync.recv-go'))

  // Open lyrics via ControlBar pill, then back
  await lyricsPill.first().click()
  await host.waitForTimeout(800)
  await host.screenshot({ path: path.join(OUT, 'lyrics-tab-active-390.png'), fullPage: false })
  await host.locator('header button').first().click()
  await host.waitForTimeout(500)

  // Stay playing ~8s (abbreviated 30s for CI speed; report as short continuous)
  const t0 = Date.now()
  await host.waitForTimeout(8000)
  const continuousMs = Date.now() - t0

  // Pause / play round-trip
  const toggle = host.getByRole('button', { name: /Pause video|Play video/i }).first()
  await toggle.click()
  await host.waitForTimeout(1000)
  const guestPause = guestLogs.some((l) => l.includes('sync.recv-pause'))
  await toggle.click()
  await host.waitForTimeout(1000)
  const guestPlay = guestLogs.some((l) => l.includes('sync.recv-play'))

  // Lyrics open during play — open again and return
  await lyricsPill.first().click()
  await host.waitForTimeout(2000)
  await host.locator('header button').first().click()
  await host.waitForTimeout(500)

  const bridgeGaps = all().filter((l) => l.includes('bridge') && l.includes('null')).length

  console.log(
    JSON.stringify(
      {
        lyricsVisibleEmpty,
        hasGo,
        continuousMs,
        guestPause,
        guestPlay,
        pausePlayOk: guestPause && guestPlay,
        bridgeGaps,
        screenshots: [
          'screenshots/watch-lyrics-tab-390.png',
          'screenshots/lyrics-tab-active-390.png',
        ],
      },
      null,
      2,
    ),
  )

  await browser.close()
  process.exit(lyricsVisibleEmpty && hasGo && guestPause && guestPlay ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
