export type LyricLine = {
  at: number
  text: string
  translation?: string
}

export type LyricsPayload = {
  videoId: string
  trackName: string
  artistName: string
  durationSec: number
  lines: LyricLine[]
  synced: boolean
  /** Applied to current-time matching; ±0.5s steps. No Stitch UI — default 0. */
  offsetSec: number
  source: 'lrclib' | 'none'
  translated: boolean
  translateSkipped: boolean
  fetchedAt: number
}

export type LyricsStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

export type TranslateProvider = {
  id: string
  translateLines: (
    lines: string[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<string[]>
}
