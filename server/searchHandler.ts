import { SAMPLE_RESULTS } from '../src/lib/search/fallbackData.ts'
import type { SearchFilter, SearchResponse, VideoItem } from '../src/lib/search/types.ts'

const cache = new Map<string, { at: number; body: SearchResponse }>()
const CACHE_TTL_MS = 10 * 60 * 1000

function parseDuration(iso: string): number {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/)
  if (!m) return 0
  return (
    (Number(m[1] ?? 0) * 3600) +
    (Number(m[2] ?? 0) * 60) +
    Number(m[3] ?? 0)
  )
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function filterQuery(q: string, filter: SearchFilter): string {
  if (filter === 'music') return `${q} music`
  if (filter === 'live') return `${q} live`
  return q
}

function videoType(filter: SearchFilter): string | undefined {
  if (filter === 'live') return 'liveEvent'
  return undefined
}

async function youtubeSearch(
  q: string,
  filter: SearchFilter,
  apiKey: string,
): Promise<VideoItem[]> {
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    maxResults: '12',
    q: filterQuery(q, filter),
    videoEmbeddable: 'true',
    key: apiKey,
  })
  if (filter === 'music') params.set('videoCategoryId', '10')
  const vt = videoType(filter)
  if (vt) params.set('eventType', 'live')

  const searchRes = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params}`,
  )
  if (!searchRes.ok) {
    const err = await searchRes.text()
    throw new Error(`search.list failed: ${searchRes.status} ${err}`)
  }
  const searchJson = (await searchRes.json()) as {
    items?: Array<{
      id: { videoId?: string }
      snippet: {
        title: string
        channelTitle: string
        thumbnails: { medium?: { url: string }; high?: { url: string } }
      }
    }>
  }
  const ids = (searchJson.items ?? [])
    .map((i) => i.id.videoId)
    .filter((id): id is string => Boolean(id))
  if (ids.length === 0) return []

  const detailsParams = new URLSearchParams({
    part: 'contentDetails,snippet',
    id: ids.join(','),
    key: apiKey,
  })
  const detailsRes = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?${detailsParams}`,
  )
  if (!detailsRes.ok) {
    throw new Error(`videos.list failed: ${detailsRes.status}`)
  }
  const detailsJson = (await detailsRes.json()) as {
    items?: Array<{
      id: string
      snippet: {
        title: string
        channelTitle: string
        thumbnails: { medium?: { url: string }; high?: { url: string } }
      }
      contentDetails: { duration: string }
    }>
  }

  return (detailsJson.items ?? []).map((item) => {
    const durationSec = parseDuration(item.contentDetails.duration)
    return {
      videoId: item.id,
      title: item.snippet.title,
      channelTitle: item.snippet.channelTitle,
      thumbnail:
        item.snippet.thumbnails.medium?.url ??
        item.snippet.thumbnails.high?.url ??
        `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`,
      durationSec,
      durationLabel: formatDuration(durationSec),
    }
  })
}

export async function handleSearchRequest(input: {
  q: string
  filter: string
}): Promise<{ status: number; body: SearchResponse }> {
  const q = input.q.trim()
  const filter = (['all', 'music', 'videos', 'live'].includes(input.filter)
    ? input.filter
    : 'all') as SearchFilter

  if (!q) {
    return { status: 200, body: { results: [], fallback: false } }
  }

  const cacheKey = `${filter}:${q.toLowerCase()}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { status: 200, body: hit.body }
  }

  const apiKey = process.env.YOUTUBE_API_KEY
  if (!apiKey) {
    const matched = SAMPLE_RESULTS.filter((r) =>
      `${r.title} ${r.channelTitle}`.toLowerCase().includes(q.toLowerCase()),
    )
    const body: SearchResponse = {
      results: matched,
      fallback: true,
      notice:
        matched.length > 0
          ? 'Sample results (API key not set)'
          : 'Sample search (API key not set)',
    }
    cache.set(cacheKey, { at: Date.now(), body })
    return { status: 200, body }
  }

  try {
    const results = await youtubeSearch(q, filter, apiKey)
    const body: SearchResponse = { results, fallback: false }
    cache.set(cacheKey, { at: Date.now(), body })
    return { status: 200, body }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const quota =
      message.includes('403') ||
      message.toLowerCase().includes('quota') ||
      message.includes('429')
    const body: SearchResponse = {
      results: SAMPLE_RESULTS.slice(0, 6),
      fallback: true,
      notice: quota
        ? 'Sample results (API quota reached)'
        : 'Sample results (search unavailable)',
    }
    return { status: 200, body }
  }
}
