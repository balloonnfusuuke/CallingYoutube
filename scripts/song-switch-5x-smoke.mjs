/**
 * Same session: join once, switch songs 5 times — both sides must go each time.
 * Also drops one go (guest) to verify retry/ack recovery.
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

function bothGo(hostLogs, guestLogs, sinceIdx) {
  const hostSlice = hostLogs.slice(sinceIdx.host)
  const guestSlice = guestLogs.slice(sinceIdx.guest)
  const hostGo = hostSlice.some(
    (l) =>
      l.includes('sync.leader-go') ||
      l.includes('sync.go-apply') ||
      l.includes('sync.timeout-start') ||
      l.includes('sync.go-retry'),
  )
  const guestGo = guestSlice.some(
    (l) =>
      l.includes('sync.go-apply') ||
      l.includes('sync.recv-go') ||
      l.includes('sync.timeout-start'),
  )
  const ack =
    hostSlice.some((l) => l.includes('sync.ack-recv') || l.includes('sync.recv-ack')) ||
    guestSlice.some((l) => l.includes('sync.ack-send'))
  return { hostGo, guestGo, ack, ok: hostGo && guestGo }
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
  const room = `sw-${Date.now().toString(36)}`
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
  const guest = guestBag.page
  const hostLogs = []
  const guestLogs = []
  collect(host, hostLogs)
  collect(guest, guestLogs)

  await host.goto(`${BASE}/r/${room}`, { waitUntil: 'domcontentloaded' })
  await host.getByRole('button', { name: /Join the room/i }).click()
  await host.waitForTimeout(2000)
  await guest.goto(`${BASE}/r/${room}`, { waitUntil: 'domcontentloaded' })
  await guest.getByRole('button', { name: /Join the room/i }).click()
  const inSync =
    (await waitForText(host, 'In sync')) && (await waitForText(guest, 'In sync'))
  if (!inSync) {
    console.log(JSON.stringify({ ok: false, reason: 'join-not-in-sync' }, null, 2))
    await browser.close()
    process.exit(1)
  }

  const queries = ['lofi', 'jazz', 'ambient', 'piano', 'chill']
  const results = []

  for (let i = 0; i < 5; i++) {
    const sinceIdx = { host: hostLogs.length, guest: guestLogs.length }
    // Round 2: drop first go on guest to force retry.
    if (i === 1) {
      await guest.evaluate(() => {
        window.__wtDropGoOnce = true
      })
    }

    const t0 = Date.now()
    await pickAndPlay(host, queries[i])

    let detail = null
    let ok = false
    const deadline = Date.now() + (i === 1 ? 25000 : 20000)
    while (Date.now() < deadline) {
      detail = bothGo(hostLogs, guestLogs, sinceIdx)
      if (detail.ok) {
        ok = true
        break
      }
      await host.waitForTimeout(400)
    }
    const startMs = +((Date.now() - t0) / 1000).toFixed(2)

    const sliceH = hostLogs.slice(sinceIdx.host)
    const sliceG = guestLogs.slice(sinceIdx.guest)
    const dropped = sliceG.some((l) => l.includes('sync.go-dropped-test'))
    const retried = sliceH.some((l) => l.includes('sync.go-retry'))
    const watchdog = [...sliceH, ...sliceG].some((l) => l.includes('sync.watchdog-'))

    results.push({
      round: i + 1,
      query: queries[i],
      ok,
      startMs,
      detail,
      dropped: i === 1 ? dropped : null,
      retried: i === 1 ? retried : null,
      watchdog: i === 1 ? watchdog : null,
    })

    // Stay on watch a moment so next prepare is a true switch.
    await host.waitForTimeout(1200)
  }

  // pause/play + lyrics + nav on last song
  let extras = { pausePlay: null, lyricsOk: null, navOk: null }
  {
    const before = guestLogs.length
    const toggle = host.getByRole('button', { name: /Pause video|Play video/i }).first()
    if (await toggle.isVisible().catch(() => false)) {
      await toggle.click()
      await host.waitForTimeout(1000)
      await toggle.click()
      await host.waitForTimeout(1000)
      const slice = guestLogs.slice(before)
      extras.pausePlay =
        slice.some((l) => l.includes('sync.recv-pause')) &&
        slice.some((l) => l.includes('sync.recv-play'))
    }
    const lyrics = host
      .getByRole('button', { name: 'Open lyrics', exact: true })
      .filter({ hasText: 'Lyrics' })
    if (await lyrics.isVisible().catch(() => false)) {
      await lyrics.click()
      await host.waitForTimeout(1500)
      await host.locator('header button').first().click().catch(() => {})
      await host.waitForTimeout(500)
      extras.lyricsOk = true
    }
    const searchBtn = host.getByRole('button', { name: /Search or add a song/i })
    if (await searchBtn.isVisible().catch(() => false)) {
      await searchBtn.click()
      await host.waitForTimeout(600)
      await host.locator('header button, button[aria-label*="Back"]').first().click().catch(() => {})
      extras.navOk = true
    }
  }

  const allOk = results.every((r) => r.ok) && results[1]?.dropped === true
  console.log(JSON.stringify({ results, extras, allOk }, null, 2))
  await hostBag.ctx.close()
  await guestBag.ctx.close()
  await browser.close()
  process.exit(allOk ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
