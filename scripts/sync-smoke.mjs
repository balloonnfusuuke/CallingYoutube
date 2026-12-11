/**
 * Sync state-machine smoke: 2 browsers, join, confirm In sync, pick a song, watch logs.
 * Usage: node scripts/sync-smoke.mjs
 */
import { chromium } from 'playwright'

const BASE = process.env.WT_BASE || 'http://localhost:5173'
const ROOM = `sync-${Date.now().toString(36)}`

function collect(page, bag) {
  page.on('console', (msg) => {
    const text = msg.text()
    if (text.includes('[wt-peer]')) bag.push(text)
  })
}

async function join(page) {
  await page.goto(`${BASE}/r/${ROOM}`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /Join the room/i }).click()
}

async function waitForText(page, needle, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const text = await page.locator('body').innerText()
    if (text.includes(needle)) return true
    await page.waitForTimeout(400)
  }
  return false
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
  const hostLogs = []
  const guestLogs = []
  const hostCtx = await browser.newContext({ permissions: ['camera', 'microphone'] })
  const guestCtx = await browser.newContext({ permissions: ['camera', 'microphone'] })
  await hostCtx.grantPermissions(['camera', 'microphone'], { origin: BASE })
  await guestCtx.grantPermissions(['camera', 'microphone'], { origin: BASE })
  const host = await hostCtx.newPage()
  const guest = await guestCtx.newPage()
  collect(host, hostLogs)
  collect(guest, guestLogs)

  console.log('room', ROOM)
  await join(host)
  await host.waitForTimeout(2000)
  await join(guest)

  const hostInSync = await waitForText(host, 'In sync')
  const guestInSync = await waitForText(guest, 'In sync')

  // Select + play a song
  await host.getByRole('button', { name: /Find something to watch/i }).click()
  await host.getByPlaceholder(/search/i).fill('lofi')
  await host.keyboard.press('Enter')
  await host.waitForTimeout(2500)
  const playRow = host.locator('button').filter({ hasText: /Play|Watch|Add/i }).first()
  if (await playRow.count()) {
    await playRow.click()
  } else {
    // Click first result title area
    await host.locator('ul li, [role="list"] > *').first().click().catch(() => {})
  }
  await host.waitForTimeout(10000)

  const all = [...hostLogs, ...guestLogs]
  const prepareOk = all.some((l) => l.includes('sync.send-prepare') || l.includes('sync.recv-prepare') || l.includes('sync.prepare'))
  const goOk = all.some((l) => l.includes('sync.leader-go') || l.includes('sync.recv-go') || l.includes('sync.go-apply') || l.includes('sync.timeout-start'))
  const bufferingPause = all.some((l) => l.includes('recv-buffering') && !l.includes('ignored'))
  const bothPlayingLogs =
    all.filter((l) => l.includes('sync.go-apply') || l.includes('sync.leader-go') || l.includes('sync.timeout-start')).length >= 1

  // Pause / resume
  let pauseResumeOk = false
  try {
    const toggle = host.getByRole('button', { name: /pause|play/i }).first()
    if (await toggle.isVisible({ timeout: 4000 }).catch(() => false)) {
      await toggle.click()
      await host.waitForTimeout(1000)
      const guestGotPause = guestLogs.some((l) => l.includes('sync.recv-pause'))
      await toggle.click()
      await host.waitForTimeout(1000)
      const guestGotPlay = guestLogs.some((l) => l.includes('sync.recv-play'))
      pauseResumeOk = guestGotPause && guestGotPlay
    }
  } catch {
    /* optional if YT blocked */
  }

  // Stay on watch ~ briefly; ensure no pause spam
  await host.waitForTimeout(5000)
  const pauseSends = all.filter((l) => l.includes('sync.send-pause')).length
  const pauseRecvs = all.filter((l) => l.includes('sync.recv-pause')).length

  const summary = {
    room: ROOM,
    hostInSync,
    guestInSync,
    prepareOk,
    goOk,
    bothPlayingLogs,
    bufferingPauseEcho: bufferingPause,
    pauseResumeOk,
    pauseSends,
    pauseRecvs,
    syncEvents: all.filter((l) => l.includes('sync.')),
  }
  console.log(JSON.stringify(summary, null, 2))

  const ok = hostInSync && guestInSync && !bufferingPause && prepareOk
  await browser.close()
  process.exit(ok ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
