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
  /** True only when translation finished successfully for all needed lines. */
  translated: boolean
  translateSkipped: boolean
  fetchedAt: number
}

export type LyricsStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

/** Called after each successful batch (from inclusive, to exclusive). */
export type TranslateBatchCallback = (
  from: number,
  to: number,
  translatedSlice: string[],
) => void

export type TranslateProvider = {
  id: string
  translateLines: (
    lines: string[],
    onProgress?: (done: number, total: number) => void,
    onBatch?: TranslateBatchCallback,
  ) => Promise<string[]>
}
