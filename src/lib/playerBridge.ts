export type PlayerBridge = {
  beginHandshake: (seq: number, videoId: string, at: number, isLeader: boolean) => void
  onRemotePlayerReady: (seq: number, videoId: string) => void
  onGo: (seq: number, videoId: string, at: number) => void
  pause: () => void
  resume: () => void
  seek: (at: number) => void
  stop: () => void
  getCurrentTime: () => number
  /** Position-only catch-up; never pause/play from drift. */
  applySeekDrift: (at: number) => void
}
