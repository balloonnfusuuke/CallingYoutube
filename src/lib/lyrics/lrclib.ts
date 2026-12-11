import { parseLrc, plainToLines } from './lrc'
import { parseVideoTitle } from './parseTitle'
import type { LyricLine } from './types'

const CLIENT = 'WatchTogether/1.0 (https://calling-youtube.vercel.app)'

type LrclibTrack = {
  id?: number
  name?: string
  trackName?: string
  artistName?: string
  duration?: number
  syncedLyrics?: string | null
  plainLyrics?: string | null
  instrumental?: boolean
}

async function lrclibFetch(url: string): Promise<Response> {
  return fetch(url, {
    headers: {
      'Lrclib-Client': CLIENT,
    },
  })
}

function isInstrumentalName(c: LrclibTrack) {
  const blob = `${c.trackName ?? ''} ${c.name ?? ''}`.toLowerCase()
  return c.instrumental === true || /\binst(?:rumental)?\b|\(inst\)/.test(blob)
}

function pickClosest(
  candidates: LrclibTrack[],
  durationSec: number,
): LrclibTrack | null {
  const withLyrics = candidates.filter(
    (c) =>
      !isInstrumentalName(c) && (c.syncedLyrics || c.plainLyrics),
  )
  const pool = withLyrics.length
    ? withLyrics
    : candidates.filter((c) => c.syncedLyrics || c.plainLyrics)
  if (!pool.length) return null
  if (!durationSec) return pool[0]
  // Prefer within ±6s when available
  const tight = pool
    .filter((c) => Math.abs((c.duration ?? 0) - durationSec) <= 6)
    .sort(
      (a, b) =>
        Math.abs((a.duration ?? 0) - durationSec) -
        Math.abs((b.duration ?? 0) - durationSec),
    )
  if (tight[0]) return tight[0]
  return [...pool].sort(
    (a, b) =>
      Math.abs((a.duration ?? 0) - durationSec) -
      Math.abs((b.duration ?? 0) - durationSec),
  )[0]
}

function linesFromTrack(track: LrclibTrack): { lines: LyricLine[]; synced: boolean } {
  if (track.syncedLyrics?.trim()) {
    return { lines: parseLrc(track.syncedLyrics), synced: true }
  }
  if (track.plainLyrics?.trim()) {
    return { lines: plainToLines(track.plainLyrics), synced: false }
  }
  return { lines: [], synced: false }
}

export async function fetchLrclibLyrics(
  title: string,
  channelTitle: string,
  durationSec: number,
): Promise<{
  lines: LyricLine[]
  synced: boolean
  trackName: string
  artistName: string
  durationSec: number
} | null> {
  const guess = parseVideoTitle(title, channelTitle)

  const getUrl = new URL('https://lrclib.net/api/get')
  getUrl.searchParams.set('artist_name', guess.artistName)
  getUrl.searchParams.set('track_name', guess.trackName)
  if (durationSec > 0) {
    getUrl.searchParams.set('duration', String(Math.round(durationSec)))
  }

  try {
    const getRes = await lrclibFetch(getUrl.toString())
    if (getRes.ok) {
      const track = (await getRes.json()) as LrclibTrack
      const parsed = linesFromTrack(track)
      if (parsed.lines.length) {
        return {
          ...parsed,
          trackName: track.trackName || guess.trackName,
          artistName: track.artistName || guess.artistName,
          durationSec: track.duration ?? durationSec,
        }
      }
    }
  } catch {
    /* fall through to search */
  }

  try {
    const searchUrl = new URL('https://lrclib.net/api/search')
    searchUrl.searchParams.set('q', guess.query)
    const searchRes = await lrclibFetch(searchUrl.toString())
    if (!searchRes.ok) return null
    const list = (await searchRes.json()) as LrclibTrack[]
    const best = pickClosest(Array.isArray(list) ? list : [], durationSec)
    if (!best) return null
    const parsed = linesFromTrack(best)
    if (!parsed.lines.length) return null
    return {
      ...parsed,
      trackName: best.trackName || guess.trackName,
      artistName: best.artistName || guess.artistName,
      durationSec: best.duration ?? durationSec,
    }
  } catch {
    return null
  }
}
