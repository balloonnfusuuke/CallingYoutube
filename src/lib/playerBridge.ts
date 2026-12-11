export type PlayerBridge = {
  beginHandshake: (seq: number, videoId: string, at: number) => void
  onRemotePlayerReady: (seq: number, videoId: string) => void
  onGo: (seq: number, videoId: string, at: number) => void
  pause: () => void
  resume: () => void
  seek: (at: number) => void
  stop: () => void
  getCurrentTime: () => number
  applySeekDrift: (at: number, playing: boolean) => void
}
