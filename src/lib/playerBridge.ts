export type PlayerBridge = {
  /** Start a new song generation — resets all handshake flags/timers. */
  beginHandshake: (gen: number, videoId: string, at: number, isLeader: boolean) => void
  onRemotePlayerReady: (gen: number, videoId: string) => void
  /** Apply go for this generation (idempotent). */
  onGo: (gen: number, videoId: string, at: number) => void
  /** Peer confirmed playing after go. */
  onGoAck: (gen: number, videoId: string) => void
  pause: () => void
  resume: () => void
  seek: (at: number) => void
  stop: () => void
  getCurrentTime: () => number
  /** Position-only catch-up; never pause/play from drift. */
  applySeekDrift: (at: number) => void
}
