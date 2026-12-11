import type { LyricsPayload } from './types'

const PREFIX = 'wt-lyrics-v1:'

export function loadLyricsCache(videoId: string): LyricsPayload | null {
  try {
    const raw = localStorage.getItem(PREFIX + videoId)
    if (!raw) return null
    return JSON.parse(raw) as LyricsPayload
  } catch {
    return null
  }
}

export function saveLyricsCache(payload: LyricsPayload) {
  try {
    localStorage.setItem(PREFIX + payload.videoId, JSON.stringify(payload))
  } catch {
    /* quota */
  }
}
