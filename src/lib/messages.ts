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

/** Song generation — prepare bumps this; stale gens are dropped. */
export type SyncGen = number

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
      gen?: SyncGen
      snapshot: RoomSnapshot
    }
  | {
      type: 'play'
      t: number
      seq: number
      gen: SyncGen
      videoId: string
      at: number
    }
  | {
      type: 'pause'
      t: number
      seq: number
      gen: SyncGen
      videoId: string
      at: number
    }
  | {
      type: 'seek'
      t: number
      seq: number
      gen: SyncGen
      videoId: string
      at: number
    }
  | {
      type: 'load'
      t: number
      seq: number
      gen?: SyncGen
      video: VideoItem
      at: number
      playing: boolean
    }
  | {
      type: 'next'
      t: number
      seq: number
      gen?: SyncGen
      video: VideoItem | null
      queue: QueueItem[]
      at: number
      playing: boolean
    }
  | {
      /** Cue a video and wait for both sides before playing. `seq` is the generation. */
      type: 'prepare'
      t: number
      seq: number
      gen: SyncGen
      video: VideoItem
      at: number
      queue?: QueueItem[]
    }
  | {
      /** Local player finished cueing and can start. */
      type: 'player-ready'
      t: number
      seq: number
      gen: SyncGen
      videoId: string
    }
  | {
      /** Both sides (or timeout) — start playback now. Idempotent per gen. */
      type: 'go'
      t: number
      seq: number
      gen: SyncGen
      videoId: string
      at: number
    }
  | {
      /** Follower (or peer) confirms local player reached playing after go. */
      type: 'go-ack'
      t: number
      seq: number
      gen: SyncGen
      videoId: string
    }
  | {
      type: 'heartbeat'
      t: number
      seq: number
      gen: SyncGen
      videoId: string | null
      at: number
      playing: boolean
    }
  | {
      type: 'buffering'
      t: number
      seq: number
      gen?: SyncGen
    }
  | {
      type: 'ready'
      t: number
      seq: number
      gen?: SyncGen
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

/** Resolve generation: prefer explicit gen, else seq (prepare-era messages). */
export function messageGen(msg: { gen?: number; seq: number }): number {
  return msg.gen ?? msg.seq
}

export const PREPARE_WAIT_MS = 5000
/** Leader resends go if follower ack is missing. */
export const GO_ACK_WAIT_MS = 3000
/** Authority vs local player mismatch before self-heal. */
export const WATCHDOG_MISMATCH_MS = 2000
export const MAX_GO_RETRIES = 5
