const SAMPLE_RESULTS = [
  {
    videoId: 'jfKfPfyJRdk',
    title: 'lofi hip hop radio - beats to relax/study to',
    channelTitle: 'Lofi Girl',
    thumbnail: 'https://i.ytimg.com/vi/jfKfPfyJRdk/mqdefault.jpg',
    durationSec: 0,
    durationLabel: 'LIVE',
  },
  {
    videoId: '5qap5aO4i9A',
    title: 'lofi hip hop radio - beats to sleep/chill to',
    channelTitle: 'Lofi Girl',
    thumbnail: 'https://i.ytimg.com/vi/5qap5aO4i9A/mqdefault.jpg',
    durationSec: 0,
    durationLabel: 'LIVE',
  },
  {
    videoId: 'DWcJFNfaw9c',
    title: 'Coffee Shop Radio - 24/7 Background Music',
    channelTitle: 'STEEZYASFUCK',
    thumbnail: 'https://i.ytimg.com/vi/DWcJFNfaw9c/mqdefault.jpg',
    durationSec: 0,
    durationLabel: 'LIVE',
  },
  {
    videoId: 'lTRiuFIWV54',
    title: '1 A.M Study Session - lofi hip hop',
    channelTitle: 'Lofi Girl',
    thumbnail: 'https://i.ytimg.com/vi/lTRiuFIWV54/mqdefault.jpg',
    durationSec: 3763,
    durationLabel: '01:02:43',
  },
  {
    videoId: '7NOSDKbWQlQ',
    title: 'Rainy Day in Kyoto - Ambient Study Music',
    channelTitle: 'Ambient Atmosphere',
    thumbnail: 'https://i.ytimg.com/vi/7NOSDKbWQlQ/mqdefault.jpg',
    durationSec: 3600,
    durationLabel: '01:00:00',
  },
  {
    videoId: '4xDzrJKXOOY',
    title: 'synthwave radio - beats to chill/game to',
    channelTitle: 'Lofi Girl',
    thumbnail: 'https://i.ytimg.com/vi/4xDzrJKXOOY/mqdefault.jpg',
    durationSec: 0,
    durationLabel: 'LIVE',
  },
]

const cache = new Map()
const CACHE_TTL_MS = 10 * 60 * 1000

function parseDuration(iso) {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/)
  if (!m) return 0
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}

function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function filterQuery(q, filter) {
  if (filter === 'music') return `${q} music`
  if (filter === 'live') return `${q} live`
  return q
}

async function youtubeSearch(q, filter, apiKey) {
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    maxResults: '12',
    q: filterQuery(q, filter),
    videoEmbeddable: 'true',
    key: apiKey,
  })
  if (filter === 'music') params.set('videoCategoryId', '10')
  if (filter === 'live') params.set('eventType', 'live')

  const searchRes = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params}`,
  )
  if (!searchRes.ok) {
    const err = await searchRes.text()
    throw new Error(`search.list failed: ${searchRes.status} ${err}`)
  }
  const searchJson = await searchRes.json()
  const ids = (searchJson.items ?? [])
    .map((i) => i.id?.videoId)
    .filter(Boolean)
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
  const detailsJson = await detailsRes.json()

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

async function handleSearchRequest({ q, filter }) {
  const query = String(q || '').trim()
  const nextFilter = ['all', 'music', 'videos', 'live'].includes(filter)
    ? filter
    : 'all'

  if (!query) {
    return { status: 200, body: { results: [], fallback: false } }
  }

  const cacheKey = `${nextFilter}:${query.toLowerCase()}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { status: 200, body: hit.body }
  }

  const apiKey = process.env.YOUTUBE_API_KEY
  if (!apiKey) {
    const matched = SAMPLE_RESULTS.filter((r) =>
      `${r.title} ${r.channelTitle}`.toLowerCase().includes(query.toLowerCase()),
    )
    const body = {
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
    const results = await youtubeSearch(query, nextFilter, apiKey)
    const body = { results, fallback: false }
    cache.set(cacheKey, { at: Date.now(), body })
    return { status: 200, body }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const quota =
      message.includes('403') ||
      message.toLowerCase().includes('quota') ||
      message.includes('429')
    const body = {
      results: SAMPLE_RESULTS.slice(0, 6),
      fallback: true,
      notice: quota
        ? 'Sample results (API quota reached)'
        : 'Sample results (search unavailable)',
    }
    return { status: 200, body }
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }
  const q = typeof req.query.q === 'string' ? req.query.q : ''
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all'
  const result = await handleSearchRequest({ q, filter })
  res.status(result.status).json(result.body)
}
