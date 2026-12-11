import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve('screenshots')
const APP = path.join(ROOT, 'app')
const STITCH = path.join(ROOT, 'stitch')
fs.mkdirSync(APP, { recursive: true })
fs.mkdirSync(STITCH, { recursive: true })

const viewport = { width: 390, height: 844 }

async function shot(page, file) {
  await page.waitForTimeout(400)
  await page.screenshot({ path: file, type: 'png' })
  console.log('saved', file)
}

const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
const context = await browser.newContext({
  viewport,
  permissions: ['camera', 'microphone'],
})
const page = await context.newPage()

const stitchPages = [
  ['room_entry', 'http://localhost:5174/room_entry_invite/code.html'],
  ['waiting', 'http://localhost:5174/waiting_for_your_partner/code.html'],
  ['watch', 'http://localhost:5174/watching_video_together/code.html'],
  ['select', 'http://localhost:5174/select/code.html'],
  ['search', 'http://localhost:5174/search/code.html'],
  ['queue', 'http://localhost:5174/queue/code.html'],
  ['chat', 'http://localhost:5174/chat/code.html'],
  ['empty_states', 'http://localhost:5174/empty_states/code.html'],
]

for (const [name, url] of stitchPages) {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await shot(page, path.join(STITCH, `${name}.png`))
}

await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
await shot(page, path.join(APP, 'create_a_room.png'))

const room = `cmp-${Date.now().toString(36).slice(-5)}`
await page.goto(`http://localhost:5173/r/${room}`, { waitUntil: 'domcontentloaded' })
await shot(page, path.join(APP, 'room_entry.png'))

await page.getByRole('button', { name: 'Join the room' }).click()
await page.waitForTimeout(3000)
await shot(page, path.join(APP, 'waiting.png'))

const page2 = await context.newPage()
await page2.goto(`http://localhost:5173/r/${room}`, { waitUntil: 'domcontentloaded' })
await page2.getByRole('button', { name: 'Join the room' }).click()
await page.waitForTimeout(4500)
await page.bringToFront()
await shot(page, path.join(APP, 'watch_empty.png'))

await page.getByRole('button', { name: 'Find something to watch' }).click()
await page.waitForTimeout(500)
await shot(page, path.join(APP, 'select.png'))

await page.getByPlaceholder('Search songs and videos').fill('lofi')
await page.keyboard.press('Enter')
await page.waitForTimeout(1500)
await shot(page, path.join(APP, 'search.png'))

await page.getByPlaceholder('Search songs and videos').fill('xyzzyqqqq')
await page.keyboard.press('Enter')
await page.waitForTimeout(1200)
await shot(page, path.join(APP, 'empty_no_results.png'))

await page.getByPlaceholder('Search songs and videos').fill('lofi')
await page.keyboard.press('Enter')
await page.waitForTimeout(1200)
const play = page.getByRole('button', { name: 'Play' }).first()
if (await play.count()) {
  await play.click()
  await page.waitForTimeout(2500)
  await shot(page, path.join(APP, 'watch.png'))
}

const upNext = page.getByRole('button', { name: /Up next/i })
if (await upNext.count()) {
  await upNext.click()
  await page.waitForTimeout(500)
  await shot(page, path.join(APP, 'queue.png'))
  const back = page.getByRole('button', { name: 'Back to watch screen' })
  if (await back.count()) await back.click()
  await page.waitForTimeout(300)
}

const chatBtn = page.getByRole('button', { name: 'Open chat' })
if (await chatBtn.count()) {
  await chatBtn.click()
  await page.waitForTimeout(500)
  await shot(page, path.join(APP, 'chat.png'))
}

// Empty states collage page isn't a route; copy watch_empty + no_results as named empties
fs.copyFileSync(
  path.join(APP, 'watch_empty.png'),
  path.join(APP, 'empty_nothing_playing.png'),
)

await browser.close()
console.log('done', room)
