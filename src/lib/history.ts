import type { VideoItem } from './search/types'

const KEY = 'wt-recently-played'

export function loadRecentlyPlayed(): VideoItem[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as VideoItem[]
    return Array.isArray(parsed) ? parsed.slice(0, 12) : []
  } catch {
    return []
  }
}

export function pushRecentlyPlayed(video: VideoItem): VideoItem[] {
  const prev = loadRecentlyPlayed().filter((v) => v.videoId !== video.videoId)
  const next = [video, ...prev].slice(0, 12)
  localStorage.setItem(KEY, JSON.stringify(next))
  return next
}
