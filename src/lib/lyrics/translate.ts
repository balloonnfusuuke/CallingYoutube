import type { TranslateProvider } from './types'

export const TRANSLATE_BATCH_SIZE = 8

type TranslateApiResponse = {
  lines?: string[] | null
  cached?: boolean
  error?: string
}

async function translateBatch(lines: string[]): Promise<string[] | null> {
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lines }),
    })
    if (!res.ok) return null
    const json = (await res.json()) as TranslateApiResponse
    if (!json.lines || !Array.isArray(json.lines) || json.error) return null
    if (json.lines.length !== lines.length) return null
    return json.lines
  } catch {
    return null
  }
}

/**
 * PLaMo via Vercel → Surface. Sequential batches of 8 (no parallel).
 * Empty lines are included; Surface preserves them.
 * Failed batches leave originals in place and do not abort later batches.
 */
export const plamoProvider: TranslateProvider = {
  id: 'plamo',
  async translateLines(lines, onProgress, onBatch) {
    const result = lines.map((l) => l)
    if (!lines.length) {
      onProgress?.(0, 0)
      return result
    }

    const total = lines.length
    let done = 0
    onProgress?.(0, total)

    for (let from = 0; from < lines.length; from += TRANSLATE_BATCH_SIZE) {
      const to = Math.min(from + TRANSLATE_BATCH_SIZE, lines.length)
      const slice = lines.slice(from, to)
      const translated = await translateBatch(slice)
      if (translated) {
        for (let i = 0; i < translated.length; i++) {
          result[from + i] = translated[i]
        }
        onBatch?.(from, to, translated)
      }
      // On failure: keep originals for this range; continue next batches.
      done = to
      onProgress?.(done, total)
    }

    return result
  },
}

/** Active provider — PLaMo (Surface) via /api/translate. */
export let activeTranslateProvider: TranslateProvider = plamoProvider

export function setTranslateProvider(provider: TranslateProvider) {
  activeTranslateProvider = provider
}
