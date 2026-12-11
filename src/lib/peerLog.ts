type PeerLogLevel = 'info' | 'warn' | 'error'

export function peerLog(
  level: PeerLogLevel,
  event: string,
  detail: Record<string, unknown> = {},
) {
  const payload = {
    t: new Date().toISOString(),
    event,
    ...detail,
  }
  const line = `[wt-peer] ${event}`
  if (level === 'error') console.error(line, payload)
  else if (level === 'warn') console.warn(line, payload)
  else console.info(line, payload)
}
