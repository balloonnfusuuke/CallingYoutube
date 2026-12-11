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
import {
  GO_ACK_WAIT_MS,
  MAX_GO_RETRIES,
  PREPARE_WAIT_MS,
  WATCHDOG_MISMATCH_MS,
} from '../lib/messages'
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

type Handshake = {
  gen: number
  videoId: string
  at: number
  localReady: boolean
  remoteReady: boolean
  /** Local side has applied go / started playback for this gen. */
  started: boolean
  /** Leader received go-ack from follower. */
  ackReceived: boolean
  isLeader: boolean
  prepareTimer?: number
  goRetryTimer?: number
  goRetryCount: number
}

function clearHandshakeTimers(hs: Handshake | null) {
  if (!hs) return
  if (hs.prepareTimer) window.clearTimeout(hs.prepareTimer)
  if (hs.goRetryTimer) window.clearTimeout(hs.goRetryTimer)
  hs.prepareTimer = undefined
  hs.goRetryTimer = undefined
}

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
  const handshakeRef = useRef<Handshake | null>(null)
  const lastRemoteAtRef = useRef(0)
  const mismatchSinceRef = useRef<number | null>(null)

  const tryStartRef = useRef<() => void>(() => {})
  const markLocalReadyRef = useRef<() => void>(() => {})
  const sendGoAckRef = useRef<() => void>(() => {})
  const scheduleGoRetryRef = useRef<() => void>(() => {})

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
      // After go applied, ack once we actually reach playing.
      if (hs && hs.started && next === 'playing') {
        sendGoAckRef.current()
      }
      const r = roomRef.current
      if (r.suppressPlayerEventsRef.current) return
      if (hs && !hs.started) return
      if (next === 'buffering') {
        syncLog('local-buffering', { ignore: true, gen: hs?.gen })
        return
      }
      if (next === 'ended') {
        r.nextTrack()
      }
    },
  })

  const sendGoAck = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || !hs.started) return
    syncLog('ack-send', { gen: hs.gen, videoId: hs.videoId })
    roomRef.current.broadcastGoAck(hs.gen, hs.videoId)
  }, [])

  sendGoAckRef.current = sendGoAck

  const emitGo = useCallback(
    (hs: Handshake, reason: string) => {
      syncLog(reason, { gen: hs.gen, videoId: hs.videoId, at: hs.at, retry: hs.goRetryCount })
      roomRef.current.broadcastGo(hs.gen, hs.videoId, hs.at)
    },
    [],
  )

  const scheduleGoRetry = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || !hs.isLeader || hs.ackReceived) return
    if (hs.goRetryTimer) window.clearTimeout(hs.goRetryTimer)
    hs.goRetryTimer = window.setTimeout(() => {
      const cur = handshakeRef.current
      if (!cur || cur.gen !== hs.gen || cur.ackReceived) return
      if (cur.goRetryCount >= MAX_GO_RETRIES) {
        syncLog('go-retry-exhausted', { gen: cur.gen, videoId: cur.videoId })
        return
      }
      cur.goRetryCount += 1
      emitGo(cur, 'go-retry')
      scheduleGoRetryRef.current()
    }, GO_ACK_WAIT_MS)
  }, [emitGo])

  scheduleGoRetryRef.current = scheduleGoRetry

  const tryStart = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || hs.started) return
    if (!(hs.localReady && hs.remoteReady)) return

    if (!hs.isLeader) {
      syncLog('follower-wait-go', { gen: hs.gen, videoId: hs.videoId })
      return
    }

    hs.started = true
    if (hs.prepareTimer) window.clearTimeout(hs.prepareTimer)
    hs.prepareTimer = undefined
    setSyncingStart(false)
    emitGo(hs, 'leader-go')
    startPlayback(hs.at)
    roomRef.current.confirmPlaybackStarted(hs.videoId, hs.at)
    // Leader also acks locally (self); still wait for follower ack.
    scheduleGoRetry()
  }, [emitGo, scheduleGoRetry, startPlayback])

  const markLocalReady = useCallback(() => {
    const hs = handshakeRef.current
    if (!hs || hs.started || hs.localReady) return
    hs.localReady = true
    syncLog('local-ready', {
      gen: hs.gen,
      videoId: hs.videoId,
      isLeader: hs.isLeader,
    })
    roomRef.current.broadcastPlayerReady(hs.gen, hs.videoId)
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
    if (hs.prepareTimer) window.clearTimeout(hs.prepareTimer)
    hs.prepareTimer = undefined
    setSyncingStart(false)
    syncLog('timeout-start', {
      gen: hs.gen,
      videoId: hs.videoId,
      isLeader: hs.isLeader,
    })
    const r = roomRef.current
    if (hs.isLeader) {
      emitGo(hs, 'leader-go')
      scheduleGoRetry()
    }
    startPlayback(hs.at)
    r.confirmPlaybackStarted(hs.videoId, hs.at)
  }, [emitGo, scheduleGoRetry, startPlayback])

  const beginHandshake = useCallback(
    (gen: number, videoId: string, at: number, isLeader: boolean) => {
      clearHandshakeTimers(handshakeRef.current)
      handshakeRef.current = {
        gen,
        videoId,
        at,
        localReady: false,
        remoteReady: false,
        started: false,
        ackReceived: false,
        isLeader,
        goRetryCount: 0,
      }
      mismatchSinceRef.current = null
      lastRemoteAtRef.current = at
      setSyncingStart(true)
      syncLog('prepare', { gen, videoId, at, isLeader })
      cueVideo(videoId, at)
      const hs = handshakeRef.current
      hs.prepareTimer = window.setTimeout(() => {
        forceStartAfterTimeout()
      }, PREPARE_WAIT_MS)
      window.setTimeout(() => {
        const cur = handshakeRef.current
        if (!cur || cur.gen !== gen || cur.started) return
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

  const applyGo = useCallback(
    (gen: number, videoId: string, at: number, role: string) => {
      const hs = handshakeRef.current
      const r = roomRef.current

      // Stale generation — drop.
      if (hs && hs.gen !== gen) {
        syncLog('go-stale-drop', { gen, current: hs.gen, videoId })
        return
      }

      // Idempotent: already started this gen → re-ack and ensure playing.
      if (hs && hs.gen === gen && hs.started) {
        syncLog('go-dup', { gen, videoId, role })
        withSuppress((p) => {
          p.seekTo(at, true)
          p.playVideo()
        })
        sendGoAck()
        return
      }

      if (hs && hs.gen === gen) {
        hs.started = true
        if (hs.prepareTimer) window.clearTimeout(hs.prepareTimer)
        hs.prepareTimer = undefined
      }
      setSyncingStart(false)
      syncLog('go-apply', { gen, videoId, at, role })
      startPlayback(at)
      r.confirmPlaybackStarted(videoId, at)
      // Ack immediately; also again when YT reports playing.
      sendGoAck()
    },
    [sendGoAck, startPlayback, withSuppress],
  )

  // Keep bridge registered across RoomContext identity churn (heartbeat/playback).
  useEffect(() => {
    const bridge: PlayerBridge = {
      beginHandshake,
      onRemotePlayerReady: (gen, videoId) => {
        const hs = handshakeRef.current
        if (!hs || hs.started) return
        if (hs.gen !== gen || hs.videoId !== videoId) {
          syncLog('remote-ready-stale', { gen, videoId, current: hs.gen })
          return
        }
        hs.remoteReady = true
        syncLog('remote-ready', { gen, videoId, isLeader: hs.isLeader })
        tryStartRef.current()
      },
      onGo: (gen, videoId, at) => {
        applyGo(gen, videoId, at, 'handshake')
      },
      onGoAck: (gen, videoId) => {
        const hs = handshakeRef.current
        if (!hs || hs.gen !== gen || hs.videoId !== videoId) {
          syncLog('ack-stale-drop', { gen, videoId, current: hs?.gen })
          return
        }
        hs.ackReceived = true
        if (hs.goRetryTimer) window.clearTimeout(hs.goRetryTimer)
        hs.goRetryTimer = undefined
        syncLog('ack-recv', { gen, videoId, isLeader: hs.isLeader })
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
    applyGo,
    beginHandshake,
    pause,
    resume,
    seek,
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
  const playbackGen = room.playbackGen
  useEffect(() => {
    const msg = applyRemoteCommand
    if (!msg || msg.type !== 'heartbeat') return
    const r = roomRef.current
    const gen = msg.gen ?? msg.seq
    if (
      !msg.videoId ||
      msg.videoId !== playbackVideoId ||
      (playbackGen > 0 && gen !== playbackGen)
    ) {
      syncLog('hb-stale-drop', {
        gen,
        videoId: msg.videoId,
        currentGen: playbackGen,
        currentVideo: playbackVideoId,
      })
      r.consumeRemoteCommand()
      return
    }
    lastRemoteAtRef.current = msg.at
    const local = playerRef.current?.getCurrentTime?.() ?? 0
    const behind = msg.at - local
    if (behind > DRIFT_SEEK_SEC) {
      syncLog('drift-seek', { gen, local, remote: msg.at, behind })
      withSuppress((p) => {
        p.seekTo(msg.at, true)
      })
    }
    r.consumeRemoteCommand()
  }, [applyRemoteCommand, playbackGen, playbackVideoId, playerRef, withSuppress])

  // Authority vs local player watchdog.
  const authPlaying = room.playback.playing
  const authVideoId = room.playback.video?.videoId ?? null
  useEffect(() => {
    const id = window.setInterval(() => {
      const hs = handshakeRef.current
      if (hs && !hs.started) {
        mismatchSinceRef.current = null
        return
      }
      if (!authVideoId) {
        mismatchSinceRef.current = null
        return
      }
      if (status !== 'playing' && status !== 'paused') return

      const mismatch =
        (authPlaying && status === 'paused') || (!authPlaying && status === 'playing')
      if (!mismatch) {
        mismatchSinceRef.current = null
        return
      }
      const now = Date.now()
      if (mismatchSinceRef.current == null) mismatchSinceRef.current = now
      if (now - mismatchSinceRef.current < WATCHDOG_MISMATCH_MS) return

      const gen = hs?.gen ?? playbackGen
      if (authPlaying && status === 'paused') {
        const at = lastRemoteAtRef.current || roomRef.current.playback.position
        syncLog('watchdog-play', { gen, videoId: authVideoId, at })
        withSuppress((p) => {
          p.seekTo(at, true)
          p.playVideo()
        })
      } else if (!authPlaying && status === 'playing') {
        syncLog('watchdog-pause', { gen, videoId: authVideoId })
        pause()
      }
      mismatchSinceRef.current = null
    }, 500)
    return () => window.clearInterval(id)
  }, [authPlaying, authVideoId, pause, playbackGen, status, withSuppress])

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
