import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  usePersistentYouTube,
  type PlayerStatus,
} from '../hooks/usePersistentYouTube'
import { PREPARE_WAIT_MS } from '../lib/messages'
import type { PlayerBridge } from '../lib/playerBridge'
import { useRoom } from './RoomContext'

type PlayerContextValue = {
  status: PlayerStatus
  currentTime: number
  duration: number
  qualityNote: string
  syncingStart: boolean
  pauseLocal: () => void
  resumeLocal: () => void
  seekLocal: (at: number) => void
}

const PlayerContext = createContext<PlayerContextValue | null>(null)

export const PLAYER_SLOT_ID = 'wt-player-slot'

export function PlayerHost({ children }: { children: ReactNode }) {
  const room = useRoom()
  const [syncingStart, setSyncingStart] = useState(false)
  const [frameStyle, setFrameStyle] = useState<CSSProperties>({
    position: 'fixed',
    left: -9999,
    top: 0,
    width: 320,
    height: 180,
    zIndex: 5,
    pointerEvents: 'none',
    opacity: 0,
  })
  const handshakeRef = useRef<{
    seq: number
    videoId: string
    at: number
    localReady: boolean
    remoteReady: boolean
    started: boolean
    timer?: number
  } | null>(null)

  const tryStartRef = useRef<() => void>(() => {})
  const markLocalReadyRef = useRef<() => void>(() => {})

  const {
    playerRef,
    status,
    currentTime,
    duration,
    qualityNote,
    cueVideo,
    startPlayback,
    pause,
    resume,
    seek,
    stop,
    withSuppress,
    playerElementId,
  } = usePersistentYouTube({
    enabled: true,
    onStateChange: (next) => {
      const hs = handshakeRef.current
      if (hs && !hs.started && (next === 'cued' || next === 'paused')) {
        markLocalReadyRef.current()
      }
      if (room.suppressPlayerEventsRef.current) return
      if (hs && !hs.started) return
      if (next === 'buffering') {
        room.reportBuffering()
        return
      }
      if (next === 'ended') {
        room.nextTrack()
      }
    },
  })

  const tryStart = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || hs.started) return
    if (!(hs.localReady && hs.remoteReady)) return
    hs.started = true
    if (hs.timer) window.clearTimeout(hs.timer)
    setSyncingStart(false)
    startPlayback(hs.at)
    room.broadcastGo(hs.seq, hs.videoId, hs.at)
    room.confirmPlaybackStarted(hs.videoId, hs.at)
  }, [room, startPlayback])

  const markLocalReady = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || hs.started || hs.localReady) return
    hs.localReady = true
    room.broadcastPlayerReady(hs.seq, hs.videoId)
    tryStart()
  }, [room, tryStart])

  tryStartRef.current = tryStart
  markLocalReadyRef.current = markLocalReady

  const beginHandshake = useCallback(
    (seq: number, videoId: string, at: number) => {
      if (handshakeRef.current?.timer) {
        window.clearTimeout(handshakeRef.current.timer)
      }
      handshakeRef.current = {
        seq,
        videoId,
        at,
        localReady: false,
        // Always wait for the partner's player-ready (or the 5s timeout).
        // Never treat "no video tile yet" as remote-ready — that caused solo play.
        remoteReady: false,
        started: false,
      }
      setSyncingStart(true)
      cueVideo(videoId, at)
      handshakeRef.current.timer = window.setTimeout(() => {
        const hs = handshakeRef.current
        if (!hs || hs.started) return
        hs.localReady = true
        hs.remoteReady = true
        tryStartRef.current()
      }, PREPARE_WAIT_MS)
      window.setTimeout(() => {
        const p = playerRef.current
        if (!p) return
        try {
          const st = p.getPlayerState?.()
          if (st === YT.PlayerState.CUED || st === YT.PlayerState.PAUSED) {
            markLocalReadyRef.current()
          }
        } catch {
          /* ignore */
        }
      }, 400)
    },
    [cueVideo, playerRef],
  )

  useEffect(() => {
    const bridge: PlayerBridge = {
      beginHandshake,
      onRemotePlayerReady: (seq, videoId) => {
        const hs = handshakeRef.current
        if (!hs || hs.started) return
        if (hs.seq !== seq || hs.videoId !== videoId) return
        hs.remoteReady = true
        tryStartRef.current()
      },
      onGo: (seq, videoId, at) => {
        const hs = handshakeRef.current
        if (hs && hs.seq === seq && !hs.started) {
          hs.started = true
          if (hs.timer) window.clearTimeout(hs.timer)
          setSyncingStart(false)
          startPlayback(at)
          room.confirmPlaybackStarted(videoId, at)
          return
        }
        if (hs?.started && hs.seq === seq) return
        setSyncingStart(false)
        withSuppress((p) => {
          const data = p.getVideoData?.()
          if (data?.video_id !== videoId) {
            p.loadVideoById({ videoId, startSeconds: at })
          } else {
            p.seekTo(at, true)
          }
          p.playVideo()
        })
        room.confirmPlaybackStarted(videoId, at)
      },
      pause,
      resume,
      seek,
      stop,
      getCurrentTime: () => playerRef.current?.getCurrentTime?.() ?? 0,
      applySeekDrift: (at, playing) => {
        withSuppress((p) => {
          p.seekTo(at, true)
          if (playing) p.playVideo()
          else p.pauseVideo()
        })
      },
    }
    room.registerPlayerBridge(bridge)
    return () => room.registerPlayerBridge(null)
  }, [
    beginHandshake,
    pause,
    resume,
    room,
    seek,
    startPlayback,
    stop,
    withSuppress,
    playerRef,
  ])

  const lastHb = useRef(0)
  useEffect(() => {
    if (syncingStart) return
    if (status !== 'playing' && status !== 'paused') return
    const now = Date.now()
    if (now - lastHb.current < 2000) return
    lastHb.current = now
    room.reportLocalTime(
      currentTime,
      status === 'playing',
      room.playback.video?.videoId ?? null,
    )
  }, [currentTime, room, status, syncingStart])

  useEffect(() => {
    const msg = room.applyRemoteCommand
    if (!msg || msg.type !== 'heartbeat') return
    const videoId = room.playback.video?.videoId
    if (!msg.videoId || msg.videoId !== videoId) {
      room.consumeRemoteCommand()
      return
    }
    const local = playerRef.current?.getCurrentTime?.() ?? 0
    if (Math.abs(local - msg.at) > 1.5) {
      withSuppress((p) => {
        p.seekTo(msg.at, true)
        if (msg.playing) p.playVideo()
        else p.pauseVideo()
      })
    }
    room.consumeRemoteCommand()
  }, [room, playerRef, withSuppress])

  // Keep iframe DOM stable; only move the wrapper via CSS to the Watch slot.
  const visible = room.screen === 'watch' && Boolean(room.playback.video)
  useEffect(() => {
    const update = () => {
      const slot = document.getElementById(PLAYER_SLOT_ID)
      if (visible && slot) {
        const r = slot.getBoundingClientRect()
        setFrameStyle({
          position: 'fixed',
          top: r.top,
          left: r.left,
          width: r.width,
          height: r.height,
          zIndex: 5,
          pointerEvents: 'none',
          opacity: 1,
        })
      } else {
        setFrameStyle({
          position: 'fixed',
          left: -9999,
          top: 0,
          width: 320,
          height: 180,
          zIndex: 5,
          pointerEvents: 'none',
          opacity: 0,
        })
      }
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    const id = window.setInterval(update, 250)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      window.clearInterval(id)
    }
  }, [visible, room.screen])

  const value = useMemo<PlayerContextValue>(
    () => ({
      status,
      currentTime,
      duration,
      qualityNote,
      syncingStart,
      pauseLocal: pause,
      resumeLocal: resume,
      seekLocal: seek,
    }),
    [status, currentTime, duration, qualityNote, syncingStart, pause, resume, seek],
  )

  return (
    <PlayerContext.Provider value={value}>
      <div style={frameStyle} aria-hidden={!visible}>
        <div id={playerElementId} className="h-full w-full bg-black" />
      </div>
      {children}
    </PlayerContext.Provider>
  )
}

export function usePlayer() {
  const ctx = useContext(PlayerContext)
  if (!ctx) throw new Error('usePlayer must be used within PlayerHost')
  return ctx
}

export function usePlayerOptional() {
  return useContext(PlayerContext)
}
