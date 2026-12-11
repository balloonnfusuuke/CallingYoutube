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
import { syncLog } from '../lib/peerLog'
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

const DRIFT_SEEK_SEC = 1.5

export function PlayerHost({ children }: { children: ReactNode }) {
  const room = useRoom()
  const roomRef = useRef(room)
  roomRef.current = room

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
    isLeader: boolean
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
      const r = roomRef.current
      if (r.suppressPlayerEventsRef.current) return
      if (hs && !hs.started) return
      if (next === 'buffering') {
        syncLog('local-buffering', { ignore: true })
        return
      }
      if (next === 'ended') {
        r.nextTrack()
      }
    },
  })

  const tryStart = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || hs.started) return
    if (!(hs.localReady && hs.remoteReady)) return

    if (!hs.isLeader) {
      syncLog('follower-wait-go', { seq: hs.seq, videoId: hs.videoId })
      return
    }

    hs.started = true
    if (hs.timer) window.clearTimeout(hs.timer)
    setSyncingStart(false)
    syncLog('leader-go', { seq: hs.seq, videoId: hs.videoId, at: hs.at })
    const r = roomRef.current
    r.broadcastGo(hs.seq, hs.videoId, hs.at)
    startPlayback(hs.at)
    r.confirmPlaybackStarted(hs.videoId, hs.at)
  }, [startPlayback])

  const markLocalReady = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || hs.started || hs.localReady) return
    hs.localReady = true
    syncLog('local-ready', {
      seq: hs.seq,
      videoId: hs.videoId,
      isLeader: hs.isLeader,
    })
    roomRef.current.broadcastPlayerReady(hs.seq, hs.videoId)
    tryStart()
  }, [tryStart])

  tryStartRef.current = tryStart
  markLocalReadyRef.current = markLocalReady

  const forceStartAfterTimeout = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || hs.started) return
    hs.localReady = true
    hs.remoteReady = true
    hs.started = true
    if (hs.timer) window.clearTimeout(hs.timer)
    setSyncingStart(false)
    syncLog('timeout-start', {
      seq: hs.seq,
      videoId: hs.videoId,
      isLeader: hs.isLeader,
    })
    const r = roomRef.current
    if (hs.isLeader) {
      r.broadcastGo(hs.seq, hs.videoId, hs.at)
    }
    startPlayback(hs.at)
    r.confirmPlaybackStarted(hs.videoId, hs.at)
  }, [startPlayback])

  const beginHandshake = useCallback(
    (seq: number, videoId: string, at: number, isLeader: boolean) => {
      if (handshakeRef.current?.timer) {
        window.clearTimeout(handshakeRef.current.timer)
      }
      handshakeRef.current = {
        seq,
        videoId,
        at,
        localReady: false,
        remoteReady: false,
        started: false,
        isLeader,
      }
      setSyncingStart(true)
      syncLog('prepare', { seq, videoId, at, isLeader })
      cueVideo(videoId, at)
      handshakeRef.current.timer = window.setTimeout(() => {
        forceStartAfterTimeout()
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
    [cueVideo, forceStartAfterTimeout, playerRef],
  )

  // Keep bridge registered across RoomContext identity churn (heartbeat/playback).
  useEffect(() => {
    const bridge: PlayerBridge = {
      beginHandshake,
      onRemotePlayerReady: (seq, videoId) => {
        const hs = handshakeRef.current
        if (!hs || hs.started) return
        if (hs.seq !== seq || hs.videoId !== videoId) return
        hs.remoteReady = true
        syncLog('remote-ready', { seq, videoId, isLeader: hs.isLeader })
        tryStartRef.current()
      },
      onGo: (seq, videoId, at) => {
        const hs = handshakeRef.current
        const r = roomRef.current
        if (hs && hs.seq === seq) {
          if (hs.started) {
            syncLog('go-dup-ignored', { seq, videoId })
            return
          }
          hs.started = true
          if (hs.timer) window.clearTimeout(hs.timer)
          setSyncingStart(false)
          syncLog('go-apply', { seq, videoId, at, role: 'handshake' })
          startPlayback(at)
          r.confirmPlaybackStarted(videoId, at)
          return
        }
        setSyncingStart(false)
        syncLog('go-apply', { seq, videoId, at, role: 'late' })
        withSuppress((p) => {
          const data = p.getVideoData?.()
          if (data?.video_id !== videoId) {
            p.loadVideoById({ videoId, startSeconds: at })
          } else {
            p.seekTo(at, true)
          }
          p.playVideo()
        })
        r.confirmPlaybackStarted(videoId, at)
      },
      pause,
      resume,
      seek,
      stop,
      getCurrentTime: () => playerRef.current?.getCurrentTime?.() ?? 0,
      applySeekDrift: (at) => {
        withSuppress((p) => {
          p.seekTo(at, true)
        })
      },
    }
    roomRef.current.registerPlayerBridge(bridge)
    return () => roomRef.current.registerPlayerBridge(null)
  }, [
    beginHandshake,
    pause,
    resume,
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
    const r = roomRef.current
    r.reportLocalTime(
      currentTime,
      status === 'playing',
      r.playback.video?.videoId ?? null,
    )
  }, [currentTime, status, syncingStart])

  const applyRemoteCommand = room.applyRemoteCommand
  const playbackVideoId = room.playback.video?.videoId
  useEffect(() => {
    const msg = applyRemoteCommand
    if (!msg || msg.type !== 'heartbeat') return
    const r = roomRef.current
    if (!msg.videoId || msg.videoId !== playbackVideoId) {
      r.consumeRemoteCommand()
      return
    }
    const local = playerRef.current?.getCurrentTime?.() ?? 0
    const behind = msg.at - local
    if (behind > DRIFT_SEEK_SEC) {
      syncLog('drift-seek', { local, remote: msg.at, behind })
      withSuppress((p) => {
        p.seekTo(msg.at, true)
      })
    }
    r.consumeRemoteCommand()
  }, [applyRemoteCommand, playbackVideoId, playerRef, withSuppress])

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
