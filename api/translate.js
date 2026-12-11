/**
 * Relays lyric line translation to Surface PLaMo via Tailscale Funnel.
 * Env: PLAMO_TRANSLATE_URL, PLAMO_TRANSLATE_KEY (never bundled to the client).
 */

export const config = {
  maxDuration: 120,
}

const MAX_LINES = 200
const MAX_CHARS = 8000
const UPSTREAM_TIMEOUT_MS = 120_000

function readBody(req) {
  if (req.body == null) return {}
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body || '{}')
    } catch {
      return {}
    }
  }
  if (typeof req.body === 'object') return req.body
  return {}
}

function validateLines(lines) {
  if (!Array.isArray(lines)) return 'lines must be an array'
  if (lines.length > MAX_LINES) return `max ${MAX_LINES} lines`
  let total = 0
  for (const line of lines) {
    if (typeof line !== 'string') return 'each line must be a string'
    total += line.length
  }
  if (total > MAX_CHARS) return `max ${MAX_CHARS} characters total`
  return null
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const body = readBody(req) ?? {}
  const lines = body.lines
  const invalid = validateLines(lines)
  if (invalid) {
    res.status(400).json({ error: invalid })
    return
  }

  const url = process.env.PLAMO_TRANSLATE_URL
  const key = process.env.PLAMO_TRANSLATE_KEY
  if (!url || !key) {
    res.status(200).json({ lines: null, error: 'not_configured' })
    return
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)

  try {
    const upstream = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Translate-Key': key,
      },
      body: JSON.stringify({ lines }),
      signal: controller.signal,
    })

    const text = await upstream.text()
    let json
    try {
      json = JSON.parse(text)
    } catch {
      res.status(200).json({ lines: null, error: 'bad_upstream_json' })
      return
    }

    if (!upstream.ok) {
      res.status(200).json({
        lines: null,
        error: `upstream_${upstream.status}`,
        detail: typeof json?.error === 'string' ? json.error : undefined,
      })
      return
    }

    // Pass through Surface shape: { lines, cached }
    res.status(200).json(json)
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError'
    res.status(200).json({
      lines: null,
      error: aborted ? 'timeout' : 'upstream_unreachable',
    })
  } finally {
    clearTimeout(timer)
  }
}
