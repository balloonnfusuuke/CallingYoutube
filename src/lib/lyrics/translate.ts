import type { TranslateProvider } from './types'

function isTranslatable(line: string): boolean {
  const t = line.trim()
  if (!t) return false
  if (!/[\p{L}\p{N}]/u.test(t)) return false
  return true
}

type TranslateApiResponse = {
  lines?: string[] | null
  cached?: boolean
  error?: string
}

/**
 * PLaMo via Vercel → Tailscale Funnel → Surface.
 * One POST with all lines; Surface guarantees line alignment.
 */
export const plamoProvider: TranslateProvider = {
  id: 'plamo',
  async translateLines(lines, onProgress) {
    const result = lines.map((l) => l)
    const jobs: { index: number; text: string }[] = []
    lines.forEach((text, index) => {
      if (isTranslatable(text)) jobs.push({ index, text })
    })
    if (!jobs.length) {
      onProgress?.(0, 0)
      return result
    }

    onProgress?.(0, jobs.length)

    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: jobs.map((j) => j.text) }),
      })
      if (!res.ok) {
        onProgress?.(0, jobs.length)
        return result
      }
      const json = (await res.json()) as TranslateApiResponse
      if (!json.lines || !Array.isArray(json.lines) || json.error) {
        onProgress?.(0, jobs.length)
        return result
      }
      if (json.lines.length !== jobs.length) {
        onProgress?.(0, jobs.length)
        return result
      }
      for (let i = 0; i < jobs.length; i++) {
        result[jobs[i].index] = json.lines[i]
      }
      onProgress?.(jobs.length, jobs.length)
      return result
    } catch {
      onProgress?.(0, jobs.length)
      return result
    }
  },
}

/** Active provider — PLaMo (Surface) via /api/translate. */
export let activeTranslateProvider: TranslateProvider = plamoProvider

export function setTranslateProvider(provider: TranslateProvider) {
  activeTranslateProvider = provider
}
