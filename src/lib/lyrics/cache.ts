import type { LyricsPayload } from './types'

/** v2 invalidates MyMemory translations so PLaMo re-runs. */
const PREFIX = 'wt-lyrics-v2:'
const LEGACY_PREFIX = 'wt-lyrics-v1:'

function read(key: string): LyricsPayload | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as LyricsPayload
  } catch {
    return null
  }
}

export function loadLyricsCache(videoId: string): LyricsPayload | null {
  const v2 = read(PREFIX + videoId)
  if (v2) return v2

  // Lift lyric lines from v1 without translations (force PLaMo re-translate).
  const v1 = read(LEGACY_PREFIX + videoId)
  if (!v1) return null
  return {
    ...v1,
    translated: false,
    translateSkipped: v1.source === 'none' ? true : false,
    lines: v1.lines.map((l) => ({ at: l.at, text: l.text })),
  }
}

/** Persist complete or explicitly-partial payloads (caller sets translated flag). */
export function saveLyricsCache(payload: LyricsPayload) {
  try {
    localStorage.setItem(PREFIX + payload.videoId, JSON.stringify(payload))
  } catch {
    /* quota */
  }
}
