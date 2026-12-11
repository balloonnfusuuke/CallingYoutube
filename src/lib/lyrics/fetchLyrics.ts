import { loadLyricsCache, saveLyricsCache } from './cache'
import { fetchLrclibLyrics } from './lrclib'
import { looksJapanese } from './parseTitle'
import { activeTranslateProvider } from './translate'
import type { LyricsPayload } from './types'
import type { VideoItem } from '../search/types'

const inflight = new Map<string, Promise<LyricsPayload>>()

export async function ensureLyrics(
  video: VideoItem,
  onTranslateProgress?: (done: number, total: number) => void,
  onUpdate?: (payload: LyricsPayload) => void,
): Promise<LyricsPayload> {
  const cached = loadLyricsCache(video.videoId)
  if (cached) {
    onUpdate?.(cached)
    if (
      cached.source === 'lrclib' &&
      !cached.translated &&
      !cached.translateSkipped &&
      cached.lines.some((l) => looksJapanese(l.text))
    ) {
      return translateAndStore(cached, onTranslateProgress, onUpdate)
    }
    return cached
  }

  const existing = inflight.get(video.videoId)
  if (existing) {
    // Still notify when the shared job finishes via polling cache mid-flight
    return existing.then((p) => {
      onUpdate?.(p)
      return p
    })
  }

  const job = (async () => {
    const found = await fetchLrclibLyrics(
      video.title,
      video.channelTitle,
      video.durationSec,
    )
    if (!found || !found.lines.length) {
      const empty: LyricsPayload = {
        videoId: video.videoId,
        trackName: video.title,
        artistName: video.channelTitle,
        durationSec: video.durationSec,
        lines: [],
        synced: false,
        offsetSec: 0,
        source: 'none',
        translated: false,
        translateSkipped: true,
        fetchedAt: Date.now(),
      }
      saveLyricsCache(empty)
      onUpdate?.(empty)
      return empty
    }

    const base: LyricsPayload = {
      videoId: video.videoId,
      trackName: found.trackName,
      artistName: found.artistName,
      durationSec: found.durationSec,
      lines: found.lines,
      synced: found.synced,
      offsetSec: 0,
      source: 'lrclib',
      translated: false,
      translateSkipped: false,
      fetchedAt: Date.now(),
    }

    // Show original immediately — do not wait for translation.
    saveLyricsCache(base)
    onUpdate?.(base)

    const needsJa = base.lines.some((l) => looksJapanese(l.text))
    if (!needsJa) {
      const skipped = { ...base, translateSkipped: true }
      saveLyricsCache(skipped)
      onUpdate?.(skipped)
      return skipped
    }

    return translateAndStore(base, onTranslateProgress, onUpdate)
  })().finally(() => {
    inflight.delete(video.videoId)
  })

  inflight.set(video.videoId, job)
  return job
}

async function translateAndStore(
  base: LyricsPayload,
  onProgress?: (done: number, total: number) => void,
  onUpdate?: (payload: LyricsPayload) => void,
): Promise<LyricsPayload> {
  try {
    const texts = base.lines.map((l) => l.text)
    const translated = await activeTranslateProvider.translateLines(texts, onProgress)
    const next: LyricsPayload = {
      ...base,
      lines: base.lines.map((l, i) => ({
        ...l,
        translation: translated[i] !== l.text ? translated[i] : l.translation,
      })),
      translated: true,
      translateSkipped: false,
      fetchedAt: Date.now(),
    }
    saveLyricsCache(next)
    onUpdate?.(next)
    return next
  } catch {
    const failed = { ...base, translateSkipped: false, translated: false }
    saveLyricsCache(failed)
    onUpdate?.(failed)
    return failed
  }
}

export function prefetchLyrics(video: VideoItem) {
  void ensureLyrics(video)
}
