/**
 * Local 2-browser PeerJS smoke test (fake A/V).
 * Usage: node scripts/peer-smoke.mjs
 */
import { chromium } from 'playwright'

const BASE = process.env.WT_BASE || 'http://localhost:5173'
const ROOM = `smoke-${Date.now().toString(36)}`

function collectLogs(page, label, bag) {
  page.on('console', (msg) => {
    const text = msg.text()
    if (!text.includes('[wt-peer]')) return
    bag.push({ label, text, type: msg.type() })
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

  const hostLogs = []
  const guestLogs = []

  const hostCtx = await browser.newContext({
    permissions: ['camera', 'microphone'],
  })
  const guestCtx = await browser.newContext({
    permissions: ['camera', 'microphone'],
  })

  await hostCtx.grantPermissions(['camera', 'microphone'], { origin: BASE })
  await guestCtx.grantPermissions(['camera', 'microphone'], { origin: BASE })

  const host = await hostCtx.newPage()
  const guest = await guestCtx.newPage()
  collectLogs(host, 'host', hostLogs)
  collectLogs(guest, 'guest', guestLogs)

  console.log('room', ROOM)
  await join(host)
  await host.waitForTimeout(2500)
  await join(guest)

  // Wait for connection events
  const deadline = Date.now() + 20000
  const has = (bag, event) => bag.some((l) => l.text.includes(event))

  while (Date.now() < deadline) {
    if (
      has(hostLogs, 'data.open') &&
      has(guestLogs, 'data.open') &&
      has(hostLogs, 'media.remote-stream') &&
      has(guestLogs, 'media.remote-stream')
    ) {
      break
    }
    await host.waitForTimeout(500)
  }

  // Chat round-trip via UI if watch screen is up
  let chatOk = false
  try {
    const chatBtn = guest.getByRole('button', { name: /chat/i }).first()
    if (await chatBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await chatBtn.click()
      const input = guest.locator('input, textarea').first()
      await input.fill('ping-from-guest')
      await guest.keyboard.press('Enter')
      await host.waitForTimeout(1500)
      chatOk = hostLogs.some((l) => l.text.includes('data.recv') && l.text.includes('chat'))
        || (await host.getByText('ping-from-guest').isVisible().catch(() => false))
    }
  } catch {
    /* chat optional for smoke */
  }

  const summary = {
    room: ROOM,
    hostRole: hostLogs.find((l) => l.text.includes('role.host') || l.text.includes('role.guest')),
    guestRole: guestLogs.find((l) => l.text.includes('role.host') || l.text.includes('role.guest')),
    hostDataOpen: has(hostLogs, 'data.open'),
    guestDataOpen: has(guestLogs, 'data.open'),
    hostRemoteStream: has(hostLogs, 'media.remote-stream'),
    guestRemoteStream: has(guestLogs, 'media.remote-stream'),
    hostCallAnswer: has(hostLogs, 'media.answer'),
    guestCall: has(guestLogs, 'media.call'),
    iceHost: hostLogs.filter((l) => l.text.includes('ice')).map((l) => l.text),
    iceGuest: guestLogs.filter((l) => l.text.includes('ice')).map((l) => l.text),
    chatOk,
    hostEvents: hostLogs.map((l) => l.text),
    guestEvents: guestLogs.map((l) => l.text),
  }

  console.log(JSON.stringify(summary, null, 2))

  const ok =
    summary.hostDataOpen &&
    summary.guestDataOpen &&
    summary.hostRemoteStream &&
    summary.guestRemoteStream &&
    summary.hostCallAnswer &&
    summary.guestCall

  await browser.close()
  process.exit(ok ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
