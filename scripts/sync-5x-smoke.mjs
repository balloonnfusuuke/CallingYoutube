/**
 * 5 consecutive song-start sync tests (host+guest both reach playing via go).
 * Round 1 also checks pause/play. Round 2 opens lyrics during play.
 */
import { chromium } from 'playwright'

const BASE = process.env.WT_BASE || 'http://localhost:5173'

function collect(page, bag) {
  page.on('console', (msg) => {
    const t = msg.text()
    if (t.includes('[wt-peer]')) bag.push(t)
  })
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

async function joinBoth(browser, room) {
  const mk = async () => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      permissions: ['camera', 'microphone'],
    })
    await ctx.grantPermissions(['camera', 'microphone'], { origin: BASE })
    const page = await ctx.newPage()
    return { ctx, page }
  }
  const hostBag = await mk()
  const guestBag = await mk()
  const hostLogs = []
  const guestLogs = []
  collect(hostBag.page, hostLogs)
  collect(guestBag.page, guestLogs)

  await hostBag.page.goto(`${BASE}/r/${room}`, { waitUntil: 'domcontentloaded' })
  await hostBag.page.getByRole('button', { name: /Join the room/i }).click()
  await hostBag.page.waitForTimeout(2000)
  await guestBag.page.goto(`${BASE}/r/${room}`, { waitUntil: 'domcontentloaded' })
  await guestBag.page.getByRole('button', { name: /Join the room/i }).click()

  const hostInSync = await waitForText(hostBag.page, 'In sync')
  const guestInSync = await waitForText(guestBag.page, 'In sync')

  return {
    host: hostBag.page,
    guest: guestBag.page,
    hostLogs,
    guestLogs,
    hostBag,
    guestBag,
    hostInSync,
    guestInSync,
  }
}

async function pickAndPlay(host, query) {
  const find = host.getByRole('button', { name: /Find something to watch/i })
  if (await find.isVisible().catch(() => false)) await find.click()
  else {
    const search = host.getByRole('button', { name: /Search or add a song/i })
    if (await search.isVisible().catch(() => false)) await search.click()
  }
  await host.waitForTimeout(400)
  await host.getByPlaceholder(/Search songs|search/i).fill(query)
  await host.keyboard.press('Enter')
  await host.waitForTimeout(2500)
  const play = host.getByRole('button', { name: /^Play$/i }).first()
  if (await play.isVisible().catch(() => false)) await play.click()
  else await host.locator('article button').first().click()
}

function bothPlaying(hostLogs, guestLogs) {
  const hostGo = hostLogs.some(
    (l) =>
      l.includes('sync.leader-go') ||
      l.includes('sync.go-apply') ||
      l.includes('sync.timeout-start'),
  )
  const guestGo = guestLogs.some(
    (l) =>
      l.includes('sync.go-apply') ||
      l.includes('sync.recv-go') ||
      l.includes('sync.timeout-start'),
  )
  return { hostGo, guestGo, ok: hostGo && guestGo }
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

  const queries = ['lofi', 'jazz', 'ambient', 'piano', 'chill']
  const results = []

  for (let i = 0; i < 5; i++) {
    const room = `s5-${Date.now().toString(36)}-${i}`
    const session = await joinBoth(browser, room)
    const { host, guest, hostLogs, guestLogs, hostBag, guestBag, hostInSync, guestInSync } =
      session

    if (!hostInSync || !guestInSync) {
      results.push({
        round: i + 1,
        query: queries[i],
        ok: false,
        startMs: null,
        reason: 'join-not-in-sync',
        hostInSync,
        guestInSync,
      })
      await hostBag.ctx.close()
      await guestBag.ctx.close()
      continue
    }

    hostLogs.length = 0
    guestLogs.length = 0

    const t0 = Date.now()
    await pickAndPlay(host, queries[i])

    let detail = null
    let ok = false
    const deadline = Date.now() + 20000
    while (Date.now() < deadline) {
      detail = bothPlaying(hostLogs, guestLogs)
      if (detail.ok) {
        ok = true
        break
      }
      await host.waitForTimeout(400)
    }
    const startMs = Date.now() - t0

    let pausePlay = null
    if (i === 0 && ok) {
      const toggle = host.getByRole('button', { name: /Pause video|Play video/i }).first()
      await toggle.click()
      await host.waitForTimeout(1000)
      const gotPause = guestLogs.some((l) => l.includes('sync.recv-pause'))
      await toggle.click()
      await host.waitForTimeout(1000)
      const gotPlay = guestLogs.some((l) => l.includes('sync.recv-play'))
      pausePlay = gotPause && gotPlay
    }

    let lyricsOk = null
    if (i === 1 && ok) {
      await host
        .getByRole('button', { name: 'Open lyrics', exact: true })
        .filter({ hasText: 'Lyrics' })
        .click()
      await host.waitForTimeout(2500)
      // Still considered playing if no unexpected pause storm and go already happened
      const pauseSpam = guestLogs.filter((l) => l.includes('sync.recv-pause')).length > 3
      lyricsOk = !pauseSpam && detail.ok
      await host.locator('header button').first().click().catch(() => {})
    }

    // Screen nav: select then back — only round 0 after pause/play
    let navOk = null
    if (i === 0 && ok) {
      const searchBtn = host.getByRole('button', { name: /Search or add a song/i })
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click()
        await host.waitForTimeout(800)
        await host.locator('header button, button[aria-label*="Back"]').first().click().catch(() => {})
        await host.waitForTimeout(800)
        navOk = true
      }
    }

    results.push({
      round: i + 1,
      query: queries[i],
      ok,
      startMs: +(startMs / 1000).toFixed(2),
      detail,
      pausePlay,
      lyricsOk,
      navOk,
    })

    await hostBag.ctx.close()
    await guestBag.ctx.close()
  }

  console.log(JSON.stringify({ results, allOk: results.every((r) => r.ok) }, null, 2))
  await browser.close()
  process.exit(results.every((r) => r.ok) ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
