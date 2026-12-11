import type { QueueItem, VideoItem } from './search/types'

export type ChatMessage =
  | {
      id: string
      kind: 'text'
      from: 'you' | 'partner'
      text: string
      at: number
    }
  | {
      id: string
      kind: 'song'
      from: 'you' | 'partner'
      video: VideoItem
      at: number
    }

export interface PlaybackState {
  video: VideoItem | null
  playing: boolean
  position: number
  updatedAt: number
}

export interface RoomSnapshot {
  playback: PlaybackState
  queue: QueueItem[]
  seq: number
}

export type WireMessage =
  | {
      type: 'hello'
      role: 'host' | 'guest'
      t: number
    }
  | {
      type: 'state-request'
      t: number
    }
  | {
      type: 'state-sync'
      t: number
      seq: number
      snapshot: RoomSnapshot
    }
  | {
      type: 'play'
      t: number
      seq: number
      videoId: string
      at: number
    }
  | {
      type: 'pause'
      t: number
      seq: number
      videoId: string
      at: number
    }
  | {
      type: 'seek'
      t: number
      seq: number
      videoId: string
      at: number
    }
  | {
      type: 'load'
      t: number
      seq: number
      video: VideoItem
      at: number
      playing: boolean
    }
  | {
      type: 'next'
      t: number
      seq: number
      video: VideoItem | null
      queue: QueueItem[]
      at: number
      playing: boolean
    }
  | {
      /** Cue a video and wait for both sides before playing. */
      type: 'prepare'
      t: number
      seq: number
      video: VideoItem
      at: number
      queue?: QueueItem[]
    }
  | {
      /** Local player finished cueing and can start. */
      type: 'player-ready'
      t: number
      seq: number
      videoId: string
    }
  | {
      /** Both sides (or timeout) — start playback now. */
      type: 'go'
      t: number
      seq: number
      videoId: string
      at: number
    }
  | {
      type: 'heartbeat'
      t: number
      seq: number
      videoId: string | null
      at: number
      playing: boolean
    }
  | {
      type: 'buffering'
      t: number
      seq: number
    }
  | {
      type: 'ready'
      t: number
      seq: number
      at: number
    }
  | {
      type: 'queue-set'
      t: number
      seq: number
      queue: QueueItem[]
    }
  | {
      type: 'chat'
      t: number
      message: ChatMessage
    }

export function isNewer(incoming: { t: number; seq: number }, current: { t: number; seq: number }) {
  if (incoming.t !== current.t) return incoming.t > current.t
  return incoming.seq >= current.seq
}

export const PREPARE_WAIT_MS = 5000
