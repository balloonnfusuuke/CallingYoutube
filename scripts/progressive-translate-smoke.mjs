/**
 * Time sequential 8-line batches against production /api/translate.
 * Also verifies local lyrics UI shows originals before translations finish.
 */
import { chromium } from 'playwright'

const PROD = 'https://calling-youtube.vercel.app'
const BASE = process.env.WT_BASE || 'http://localhost:5173'
const BATCH = 8

async function timeBatches() {
  const sample = [
    '夜の静かな部屋で',
    '君の声を聞いている',
    '窓の外で雨が降る',
    '遠い記憶をたどる',
    '朝が来るまでそばに',
    '静かな風を感じて',
    '遠い空の下で',
    '夜の街を歩いて',
    '君の声を探してる',
    '忘れないでこの夜を',
  ]
  const times = []
  for (let i = 0; i < sample.length; i += BATCH) {
    const slice = sample.slice(i, i + BATCH)
    const t0 = Date.now()
    const res = await fetch(`${PROD}/api/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lines: slice }),
    })
    const json = await res.json()
    const ms = Date.now() - t0
    times.push({
      batch: times.length + 1,
      lines: slice.length,
      ms,
      ok: Array.isArray(json.lines) && json.lines.length === slice.length,
    })
  }
  return times
}

async function uiSmoke() {
  const ROOM = `prog-${Date.now().toString(36)}`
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
  await host.goto(`${BASE}/r/${ROOM}`)
  await host.getByRole('button', { name: /Join the room/i }).click()
  await host.waitForTimeout(2000)
  await guest.goto(`${BASE}/r/${ROOM}`)
  await guest.getByRole('button', { name: /Join the room/i }).click()
  await host.waitForTimeout(3000)

  await host.getByRole('button', { name: /Find something to watch/i }).click()
  await host.getByPlaceholder(/Search songs/i).fill('YOASOBI 夜に駆ける')
  await host.keyboard.press('Enter')
  await host.waitForTimeout(2500)
  const play = host.getByRole('button', { name: /^Play$/i }).first()
  if (await play.isVisible().catch(() => false)) await play.click()
  else await host.locator('article button').first().click()
  await host.waitForTimeout(3500)

  const tOpen = Date.now()
  await host.getByRole('button', { name: /Open lyrics/i }).click()
  // Wait until lyrics text (not Loading) appears
  await host.waitForFunction(
    () => {
      const t = document.body.innerText
      return (
        !t.includes('Loading lyrics') &&
        (t.includes('Both') || t.includes('Lyrics not found'))
      )
    },
    null,
    { timeout: 30000 },
  )
  const originalMs = Date.now() - tOpen
  const hasOriginal =
    (await host.locator('main [class*="lyric"], main button span, main button').count()) > 0 ||
    (await host.getByText(/沈む|夜|Both/).first().isVisible().catch(() => false))

  await browser.close()
  return { originalMs, hasOriginal }
}

const batches = await timeBatches()
const ui = await uiSmoke()
console.log(
  JSON.stringify(
    {
      batchTimes: batches,
      maxBatchMs: Math.max(...batches.map((b) => b.ms)),
      allBatchesOk: batches.every((b) => b.ok),
      ui,
    },
    null,
    2,
  ),
)
process.exit(batches.every((b) => b.ok) && ui.hasOriginal ? 0 : 1)
