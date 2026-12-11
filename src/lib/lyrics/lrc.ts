import type { LyricLine } from './types'

/** Parse LRC `[mm:ss.xx] text` lines. */
export function parseLrc(raw: string): LyricLine[] {
  const lines: LyricLine[] = []
  const re = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)/g
  for (const row of raw.split(/\r?\n/)) {
    re.lastIndex = 0
    let match: RegExpExecArray | null
    const stamps: number[] = []
    let text = ''
    while ((match = re.exec(row))) {
      const m = Number(match[1])
      const s = Number(match[2])
      const frac = match[3] ? Number(match[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0
      stamps.push(m * 60 + s + frac)
      text = match[4].trim()
    }
    if (!stamps.length) continue
    for (const at of stamps) {
      lines.push({ at, text })
    }
  }
  lines.sort((a, b) => a.at - b.at)
  return lines
}

export function plainToLines(plain: string): LyricLine[] {
  return plain
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text, i) => ({ at: i * 4, text }))
}

export function activeLineIndex(
  lines: LyricLine[],
  currentTime: number,
  offsetSec = 0,
): number {
  const t = currentTime + offsetSec
  if (!lines.length) return -1
  let idx = 0
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].at <= t) idx = i
    else break
  }
  return idx
}
