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
      // During remote-driven ops or handshake, do not emit sync side-effects.
      if (room.suppressPlayerEventsRef.current) return
      if (hs && !hs.started) return
      // Buffering must NOT pause the partner (that caused alternating stop).
      if (next === 'buffering') {
        syncLog('local-buffering', { ignore: true })
        return
      }
      if (next === 'ended') {
        room.nextTrack()
      }
    },
  })

  /**
   * Leader: when both ready (or forced), emit go and start.
   * Follower: wait for go; timeout path starts locally if go never arrives.
   */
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
    room.broadcastGo(hs.seq, hs.videoId, hs.at)
    startPlayback(hs.at)
    room.confirmPlaybackStarted(hs.videoId, hs.at)
  }, [room, startPlayback])

  const markLocalReady = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || hs.started || hs.localReady) return
    hs.localReady = true
    syncLog('local-ready', {
      seq: hs.seq,
      videoId: hs.videoId,
      isLeader: hs.isLeader,
    })
    room.broadcastPlayerReady(hs.seq, hs.videoId)
    tryStart()
  }, [room, tryStart])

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
    if (hs.isLeader) {
      room.broadcastGo(hs.seq, hs.videoId, hs.at)
    }
    startPlayback(hs.at)
    room.confirmPlaybackStarted(hs.videoId, hs.at)
  }, [room, startPlayback])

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
          room.confirmPlaybackStarted(videoId, at)
          return
        }
        // Late / out-of-handshake go: still honor authoritative start.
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
        room.confirmPlaybackStarted(videoId, at)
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

  // Heartbeat: position rebroadcast only. Never issues play/pause.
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
    // Only catch up if we are behind. Never pause/play from heartbeat.
    const local = playerRef.current?.getCurrentTime?.() ?? 0
    const behind = msg.at - local
    if (behind > DRIFT_SEEK_SEC) {
      syncLog('drift-seek', { local, remote: msg.at, behind })
      withSuppress((p) => {
        p.seekTo(msg.at, true)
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
