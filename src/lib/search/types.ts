export type SearchFilter = 'all' | 'music' | 'videos' | 'live'

export interface VideoItem {
  videoId: string
  title: string
  channelTitle: string
  thumbnail: string
  durationSec: number
  durationLabel: string
}

export interface SearchResponse {
  results: VideoItem[]
  fallback: boolean
  notice?: string
}

export interface QueueItem extends VideoItem {
  addedBy: 'you' | 'partner'
  queueId: string
}
