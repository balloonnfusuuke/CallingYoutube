import type { TranslateProvider } from './types'

const MYMEMORY = 'https://api.mymemory.translated.net/get'

function isTranslatable(line: string): boolean {
  const t = line.trim()
  if (!t) return false
  // Skip punctuation / symbols only
  if (!/[\p{L}\p{N}]/u.test(t)) return false
  return true
}

type MyMemoryResponse = {
  responseStatus?: number
  responseData?: { translatedText?: string }
  quotaFinished?: boolean
  exception_code?: string | number
}

async function translateChunk(text: string): Promise<string | null> {
  const url = new URL(MYMEMORY)
  url.searchParams.set('q', text)
  url.searchParams.set('langpair', 'ja|en')
  const res = await fetch(url.toString())
  if (!res.ok) return null
  const json = (await res.json()) as MyMemoryResponse
  if (json.quotaFinished) return null
  if (json.responseStatus !== 200) return null
  const out = json.responseData?.translatedText
  return typeof out === 'string' ? out : null
}

function splitByByteLimit(lines: string[], maxBytes = 480): string[][] {
  const batches: string[][] = []
  let cur: string[] = []
  let size = 0
  const enc = new TextEncoder()
  for (const line of lines) {
    const add = enc.encode(line).length + (cur.length ? 1 : 0)
    if (cur.length && size + add > maxBytes) {
      batches.push(cur)
      cur = [line]
      size = enc.encode(line).length
    } else {
      cur.push(line)
      size += add
    }
  }
  if (cur.length) batches.push(cur)
  return batches
}

async function translateBatch(lines: string[]): Promise<string[] | null> {
  const joined = lines.join('\n')
  const out = await translateChunk(joined)
  if (out == null) return null
  const parts = out.split(/\r?\n/)
  if (parts.length === lines.length) return parts
  // Line count mismatch → per-line
  const fallback: string[] = []
  for (const line of lines) {
    const one = await translateChunk(line)
    fallback.push(one ?? line)
  }
  return fallback
}

export const myMemoryProvider: TranslateProvider = {
  id: 'mymemory',
  async translateLines(lines, onProgress) {
    const result = lines.map((l) => l)
    const jobs: { index: number; text: string }[] = []
    lines.forEach((text, index) => {
      if (isTranslatable(text)) jobs.push({ index, text })
    })
    if (!jobs.length) return result

    const batches = splitByByteLimit(jobs.map((j) => j.text))
    let done = 0
    let cursor = 0
    for (const batch of batches) {
      const translated = await translateBatch(batch)
      if (!translated) {
        // Quota / failure — leave remaining as original
        onProgress?.(done, jobs.length)
        break
      }
      for (let i = 0; i < batch.length; i++) {
        const job = jobs[cursor + i]
        result[job.index] = translated[i]
        done++
      }
      cursor += batch.length
      onProgress?.(done, jobs.length)
    }
    return result
  },
}

/** Swap this export to change providers (e.g. PLaMo later). */
export let activeTranslateProvider: TranslateProvider = myMemoryProvider

export function setTranslateProvider(provider: TranslateProvider) {
  activeTranslateProvider = provider
}
