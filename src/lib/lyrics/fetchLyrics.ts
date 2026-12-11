import { loadLyricsCache, saveLyricsCache } from './cache'
import { fetchLrclibLyrics } from './lrclib'
import { looksJapanese } from './parseTitle'
import { activeTranslateProvider, TRANSLATE_BATCH_SIZE } from './translate'
import type { LyricLine, LyricsPayload } from './types'
import type { VideoItem } from '../search/types'

type Job = {
  promise: Promise<LyricsPayload>
  listeners: Set<(payload: LyricsPayload) => void>
  /** Bumped / cleared when abandoned; callbacks no-op if mismatched. */
  generation: number
}

const inflight = new Map<string, Job>()

function emit(job: Job | undefined, payload: LyricsPayload, extra?: (p: LyricsPayload) => void) {
  extra?.(payload)
  job?.listeners.forEach((fn) => {
    try {
      fn(payload)
    } catch {
      /* ignore */
    }
  })
}

function needsTranslation(line: LyricLine): boolean {
  return Boolean(looksJapanese(line.text) && !line.translation)
}

function isTranslationComplete(lines: LyricLine[]): boolean {
  return lines.every((l) => !needsTranslation(l))
}

/**
 * Build the full text array, but only schedule batches that still need work.
 * Provider still receives contiguous slices of the original line list.
 */
async function runBatchedTranslate(
  working: LyricsPayload,
  onProgress?: (done: number, total: number) => void,
  onPartial?: (payload: LyricsPayload) => void,
  isStale?: () => boolean,
): Promise<LyricsPayload> {
  let current = working
  const total = current.lines.length
  let done = 0
  onProgress?.(0, total)

  for (let from = 0; from < current.lines.length; from += TRANSLATE_BATCH_SIZE) {
    if (isStale?.()) return current
    const to = Math.min(from + TRANSLATE_BATCH_SIZE, current.lines.length)
    const sliceLines = current.lines.slice(from, to)
    if (!sliceLines.some(needsTranslation)) {
      done = to
      onProgress?.(done, total)
      continue
    }

    const texts = sliceLines.map((l) => l.text)
    // One batch request (slice ≤ 8 → single POST inside provider).
    const translated = await activeTranslateProvider.translateLines(texts)

    if (isStale?.()) return current

    if (translated.length === texts.length) {
      const lines = current.lines.map((l, i) => {
        if (i < from || i >= to) return l
        const t = translated[i - from]
        if (!l.text.trim()) return { ...l, translation: t ?? '' }
        if (typeof t === 'string' && t !== l.text) return { ...l, translation: t }
        return l
      })
      current = {
        ...current,
        lines,
        translated: false,
        fetchedAt: Date.now(),
      }
      // Partial cache for resume — not a complete translation.
      saveLyricsCache(current)
      onPartial?.(current)
    }
    // Failure: leave this range as original; continue.

    done = to
    onProgress?.(done, total)
  }

  const complete = isTranslationComplete(current.lines)
  current = {
    ...current,
    translated: complete,
    fetchedAt: Date.now(),
  }
  saveLyricsCache(current)
  onPartial?.(current)
  return current
}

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
      !cached.translateSkipped &&
      !isTranslationComplete(cached.lines) &&
      cached.lines.some((l) => looksJapanese(l.text))
    ) {
      return translateAndStore(cached, onTranslateProgress, onUpdate)
    }
    return cached
  }

  const existing = inflight.get(video.videoId)
  if (existing) {
    if (onUpdate) existing.listeners.add(onUpdate)
    return existing.promise
  }

  const listeners = new Set<(payload: LyricsPayload) => void>()
  if (onUpdate) listeners.add(onUpdate)

  const job: Job = {
    listeners,
    generation: 1,
    promise: Promise.resolve(null as unknown as LyricsPayload),
  }

  job.promise = (async () => {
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
      emit(job, empty)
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

    // Show originals immediately.
    saveLyricsCache(base)
    emit(job, base)

    if (!base.lines.some((l) => looksJapanese(l.text))) {
      const skipped = { ...base, translateSkipped: true, translated: true }
      saveLyricsCache(skipped)
      emit(job, skipped)
      return skipped
    }

    const gen = job.generation
    return runBatchedTranslate(
      base,
      onTranslateProgress,
      (p) => emit(job, p),
      () => inflight.get(video.videoId)?.generation !== gen,
    )
  })().finally(() => {
    const cur = inflight.get(video.videoId)
    if (cur === job) inflight.delete(video.videoId)
  })

  inflight.set(video.videoId, job)
  return job.promise
}

async function translateAndStore(
  base: LyricsPayload,
  onProgress?: (done: number, total: number) => void,
  onUpdate?: (payload: LyricsPayload) => void,
): Promise<LyricsPayload> {
  const existing = inflight.get(base.videoId)
  if (existing) {
    if (onUpdate) existing.listeners.add(onUpdate)
    return existing.promise
  }

  const listeners = new Set<(payload: LyricsPayload) => void>()
  if (onUpdate) listeners.add(onUpdate)
  const job: Job = {
    listeners,
    generation: 1,
    promise: Promise.resolve(null as unknown as LyricsPayload),
  }

  const gen = job.generation
  job.promise = runBatchedTranslate(
    {
      ...base,
      lines: base.lines.map((l) => ({ ...l })),
      translated: false,
    },
    onProgress,
    (p) => emit(job, p),
    () => inflight.get(base.videoId)?.generation !== gen,
  ).finally(() => {
    const cur = inflight.get(base.videoId)
    if (cur === job) inflight.delete(base.videoId)
  })

  inflight.set(base.videoId, job)
  return job.promise
}

/** Defer so prepare/go handshake is not delayed by LRCLIB / translate work. */
export function prefetchLyrics(video: VideoItem) {
  const run = () => {
    void ensureLyrics(video)
  }
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
  }
  if (typeof w.requestIdleCallback === 'function') {
    w.requestIdleCallback(run, { timeout: 1500 })
  } else {
    w.setTimeout(run, 0)
  }
}
