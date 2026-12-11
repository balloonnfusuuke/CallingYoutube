import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { pushRecentlyPlayed, loadRecentlyPlayed } from '../lib/history'
import { newId } from '../lib/format'
import {
  isNewer,
  messageGen,
  type ChatMessage,
  type PlaybackState,
  type WireMessage,
} from '../lib/messages'
import type { PlayerBridge } from '../lib/playerBridge'
import { syncLog } from '../lib/peerLog'
import { prefetchLyrics } from '../lib/lyrics/fetchLyrics'
import { clearSelectDraft } from '../lib/selectDraft'
import type { QueueItem, VideoItem } from '../lib/search/types'
import {
  useRoomConnection,
  type ConnectionPhase,
} from '../hooks/useRoomConnection'

export type Screen =
  | 'entry'
  | 'waiting'
  | 'watch'
  | 'select'
  | 'queue'
  | 'chat'
  | 'lyrics'

type RoomContextValue = {
  roomCode: string
  screen: Screen
  setScreen: (s: Screen) => void
  phase: ConnectionPhase
  role: 'host' | 'guest' | null
  error: string | null
  partnerHere: boolean
  dataReady: boolean
  mediaReady: boolean
  localStream: MediaStream | null
  remoteStream: MediaStream | null
  muted: boolean
  cameraOff: boolean
  playback: PlaybackState
  queue: QueueItem[]
  recent: VideoItem[]
  chat: ChatMessage[]
  unreadChat: number
  syncLabel: 'In sync' | 'Syncing' | 'Reconnecting'
  applyingRemote: boolean
  joined: boolean
  join: () => Promise<void>
  leave: () => void
  toggleMute: () => void
  toggleCamera: () => void
  playVideo: (video: VideoItem) => void
  pausePlayback: () => void
  resumePlayback: () => void
  seekPlayback: (at: number) => void
  nextTrack: () => void
  addToQueue: (video: VideoItem) => void
  removeFromQueue: (queueId: string) => void
  reorderQueue: (from: number, to: number) => void
  sendChatText: (text: string) => void
  sendChatSong: (video: VideoItem) => void
  clearUnread: () => void
  reportLocalTime: (at: number, playing: boolean, videoId: string | null) => void
  reportBuffering: () => void
  reportReady: (at: number) => void
  applyRemoteCommand: WireMessage | null
  consumeRemoteCommand: () => void
  registerPlayerBridge: (bridge: PlayerBridge | null) => void
  broadcastPlayerReady: (gen: number, videoId: string) => void
  broadcastGo: (gen: number, videoId: string, at: number) => void
  broadcastGoAck: (gen: number, videoId: string) => void
  confirmPlaybackStarted: (videoId: string, at: number) => void
  /** Current song generation (prepare seq). */
  playbackGen: number
  suppressPlayerEventsRef: React.MutableRefObject<boolean>
}

const RoomContext = createContext<RoomContextValue | null>(null)

const emptyPlayback: PlaybackState = {
  video: null,
  playing: false,
  position: 0,
  updatedAt: 0,
}

export function RoomProvider({
  roomCode,
  children,
}: {
  roomCode: string
  children: ReactNode
}) {
  const [screen, setScreen] = useState<Screen>('entry')
  const [joined, setJoined] = useState(false)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [playback, setPlayback] = useState<PlaybackState>(emptyPlayback)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [recent, setRecent] = useState<VideoItem[]>(() => loadRecentlyPlayed())
  const [chat, setChat] = useState<ChatMessage[]>([])
  const [unreadChat, setUnreadChat] = useState(0)
  const [seq, setSeq] = useState(0)
  const [applyRemoteCommand, setApplyRemoteCommand] = useState<WireMessage | null>(null)
  const [applyingRemote, setApplyingRemote] = useState(false)
  const [handshakeSyncing, setHandshakeSyncing] = useState(false)

  const seqRef = useRef(0)
  /** Song generation — advanced on every prepare; stale gens dropped. */
  const genRef = useRef(0)
  const [playbackGen, setPlaybackGen] = useState(0)
  const lastRemoteMetaRef = useRef({ t: 0, seq: 0 })
  const lastAppliedSeqRef = useRef(0)
  const playbackRef = useRef(playback)
  const queueRef = useRef(queue)
  const screenRef = useRef(screen)
  const bridgeRef = useRef<PlayerBridge | null>(null)
  const suppressPlayerEventsRef = useRef(false)
  playbackRef.current = playback
  queueRef.current = queue
  screenRef.current = screen

  const adoptGeneration = (gen: number) => {
    genRef.current = gen
    setPlaybackGen(gen)
    // Drop in-flight heartbeat from the previous song.
    setApplyRemoteCommand(null)
    setApplyingRemote(false)
  }

  /** Drop sync messages from a previous song generation. */
  const acceptGen = (incoming: { gen?: number; seq: number }, kind: string) => {
    const gen = messageGen(incoming)
    if (genRef.current > 0 && gen < genRef.current) {
      syncLog('stale-gen-drop', { kind, gen, current: genRef.current })
      return false
    }
    if (genRef.current > 0 && gen !== genRef.current && kind !== 'prepare') {
      syncLog('stale-gen-drop', { kind, gen, current: genRef.current, reason: 'mismatch' })
      return false
    }
    return true
  }

  const bumpSeq = () => {
    const next = seqRef.current + 1
    seqRef.current = next
    setSeq(next)
    return next
  }

  const noteAppliedSeq = (s: number) => {
    lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, s)
    seqRef.current = Math.max(seqRef.current, s)
    setSeq(seqRef.current)
  }

  /** Drop stale authoritative commands (older seq). */
  const acceptSeq = (incoming: { t: number; seq: number }, kind: string) => {
    if (incoming.seq < lastAppliedSeqRef.current) {
      syncLog('stale-drop', {
        kind,
        seq: incoming.seq,
        lastApplied: lastAppliedSeqRef.current,
      })
      return false
    }
    const meta = { t: incoming.t, seq: incoming.seq }
    if (!isNewer(meta, lastRemoteMetaRef.current) && incoming.seq < seqRef.current) {
      syncLog('stale-drop', { kind, seq: incoming.seq, reason: 'not-newer' })
      return false
    }
    lastRemoteMetaRef.current = meta
    noteAppliedSeq(incoming.seq)
    return true
  }

  const withRemoteSuppress = (fn: () => void) => {
    suppressPlayerEventsRef.current = true
    try {
      fn()
    } finally {
      window.setTimeout(() => {
        suppressPlayerEventsRef.current = false
      }, 500)
    }
  }

  const handleMessage = useCallback((msg: WireMessage) => {
    if (msg.type === 'chat') {
      const incoming: ChatMessage = {
        ...msg.message,
        from: 'partner',
      }
      setChat((prev) => [...prev, incoming])
      if (screenRef.current !== 'chat') {
        setUnreadChat((n) => n + 1)
      }
      return
    }

    if (msg.type === 'state-request') {
      sendRef.current?.({
        type: 'state-sync',
        t: Date.now(),
        seq: seqRef.current,
        snapshot: {
          playback: playbackRef.current,
          queue: queueRef.current,
          seq: seqRef.current,
        },
      })
      return
    }

    if (msg.type === 'hello') return

    if (msg.type === 'state-sync') {
      if (!acceptSeq(msg, 'state-sync')) return
      setPlayback(msg.snapshot.playback)
      setQueue(msg.snapshot.queue)
      if (msg.snapshot.playback.video) {
        const v = msg.snapshot.playback.video
        const gen = messageGen(msg)
        adoptGeneration(gen)
        setHandshakeSyncing(true)
        // Follower of remote snapshot — never lead the go.
        bridgeRef.current?.beginHandshake(
          gen,
          v.videoId,
          msg.snapshot.playback.position,
          false,
        )
      }
      return
    }

    // Buffering is informational only — never pause the other side.
    if (msg.type === 'buffering') {
      syncLog('recv-buffering-ignored', { gen: messageGen(msg) })
      return
    }

    if (msg.type === 'ready') {
      syncLog('recv-ready-ignored', { gen: messageGen(msg) })
      return
    }

    if (msg.type === 'player-ready') {
      const gen = messageGen(msg)
      if (!acceptGen(msg, 'player-ready')) return
      syncLog('recv-player-ready', { gen, videoId: msg.videoId })
      bridgeRef.current?.onRemotePlayerReady(gen, msg.videoId)
      return
    }

    if (msg.type === 'go-ack') {
      const gen = messageGen(msg)
      if (!acceptGen(msg, 'go-ack')) return
      syncLog('recv-ack', { gen, videoId: msg.videoId })
      bridgeRef.current?.onGoAck(gen, msg.videoId)
      return
    }

    if (msg.type === 'go') {
      const gen = messageGen(msg)
      if (!acceptGen(msg, 'go')) return
      // Test hook: drop one go to verify retry / watchdog recovery.
      const w = window as Window & { __wtDropGoOnce?: boolean }
      if (w.__wtDropGoOnce) {
        w.__wtDropGoOnce = false
        syncLog('go-dropped-test', { gen, videoId: msg.videoId })
        return
      }
      if (!acceptSeq(msg, 'go')) return
      syncLog('recv-go', { gen, videoId: msg.videoId, at: msg.at })
      withRemoteSuppress(() => {
        bridgeRef.current?.onGo(gen, msg.videoId, msg.at)
      })
      setHandshakeSyncing(false)
      setPlayback((p) =>
        p.video?.videoId === msg.videoId
          ? { ...p, playing: true, position: msg.at, updatedAt: msg.t }
          : p,
      )
      return
    }

    if (msg.type === 'prepare') {
      if (!acceptSeq(msg, 'prepare')) return
      const gen = messageGen(msg)
      adoptGeneration(gen)
      syncLog('recv-prepare', {
        gen,
        videoId: msg.video.videoId,
        at: msg.at,
      })
      if (msg.queue) setQueue(msg.queue)
      setPlayback({
        video: msg.video,
        playing: false,
        position: msg.at,
        updatedAt: msg.t,
      })
      setRecent(pushRecentlyPlayed(msg.video))
      setHandshakeSyncing(true)
      if (screenRef.current === 'waiting' || screenRef.current === 'entry') {
        setScreen('watch')
      }
      bridgeRef.current?.beginHandshake(gen, msg.video.videoId, msg.at, false)
      return
    }

    if (msg.type === 'queue-set') {
      if (!acceptSeq(msg, 'queue-set')) return
      setQueue(
        msg.queue.map((item) => ({
          ...item,
          addedBy: item.addedBy === 'you' ? 'partner' : 'you',
        })),
      )
      return
    }

    // Legacy load/next still accepted (treat as prepare)
    if (msg.type === 'load' || msg.type === 'next') {
      if (!acceptSeq(msg, msg.type)) return
      if (msg.type === 'next') setQueue(msg.queue)
      if (msg.video) {
        const gen = messageGen(msg)
        adoptGeneration(gen)
        setPlayback({
          video: msg.video,
          playing: false,
          position: msg.at,
          updatedAt: msg.t,
        })
        setRecent(pushRecentlyPlayed(msg.video))
        setHandshakeSyncing(true)
        if (screenRef.current === 'waiting' || screenRef.current === 'entry') {
          setScreen('watch')
        }
        bridgeRef.current?.beginHandshake(gen, msg.video.videoId, msg.at, false)
      }
      return
    }

    // Heartbeat: position correction only — never mutates authoritative playing.
    if (msg.type === 'heartbeat') {
      const gen = messageGen(msg)
      if (genRef.current > 0 && gen !== genRef.current) {
        syncLog('hb-gen-drop', { gen, current: genRef.current, videoId: msg.videoId })
        return
      }
      if (msg.videoId && playbackRef.current.video?.videoId !== msg.videoId) {
        syncLog('hb-video-drop', { gen, videoId: msg.videoId })
        return
      }
      syncLog('recv-heartbeat', {
        gen,
        at: msg.at,
        playing: msg.playing,
      })
      setApplyRemoteCommand(msg)
      setApplyingRemote(true)
      return
    }

    if (msg.type === 'play' || msg.type === 'pause' || msg.type === 'seek') {
      if (!acceptGen(msg, msg.type)) return
      if (!acceptSeq(msg, msg.type)) return
      const gen = messageGen(msg)
      const playing =
        msg.type === 'pause' ? false : msg.type === 'play' ? true : playbackRef.current.playing
      syncLog(`recv-${msg.type}`, {
        gen,
        videoId: msg.videoId,
        at: msg.at,
        playing,
      })
      setPlayback((prev) => {
        if (!prev.video || prev.video.videoId !== msg.videoId) return prev
        return {
          ...prev,
          playing,
          position: msg.at,
          updatedAt: msg.t,
        }
      })
      withRemoteSuppress(() => {
        if (msg.type === 'play') bridgeRef.current?.resume()
        if (msg.type === 'pause') bridgeRef.current?.pause()
        if (msg.type === 'seek') bridgeRef.current?.seek(msg.at)
      })
    }
  }, [])

  const {
    phase,
    role,
    error,
    localStream,
    muted,
    cameraOff,
    link,
    dataReady,
    join: connectJoin,
    leave: connectLeave,
    send,
    toggleMute,
    toggleCamera,
  } = useRoomConnection({
    roomCode,
    enabled: joined,
    onMessage: handleMessage,
    onRemoteStream: setRemoteStream,
  })

  const sendRef = useRef(send)
  sendRef.current = send
  const pendingPlayRef = useRef<VideoItem | null>(null)

  useEffect(() => {
    if (!joined) return
    if (phase === 'waiting') setScreen('waiting')
    if (phase === 'connected') {
      setScreen((s) => (s === 'waiting' || s === 'entry' ? 'watch' : s))
    }
  }, [joined, phase])

  // If user picked a song before the data channel opened, start prepare once linked.
  useEffect(() => {
    if (!dataReady || !pendingPlayRef.current) return
    const video = pendingPlayRef.current
    pendingPlayRef.current = null
    const s = bumpSeq()
    const t = Date.now()
    lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, s)
    adoptGeneration(s)
    setPlayback({ video, playing: false, position: 0, updatedAt: t })
    setRecent(pushRecentlyPlayed(video))
    setHandshakeSyncing(true)
    syncLog('send-prepare', { gen: s, videoId: video.videoId, pending: true })
    send({
      type: 'prepare',
      t,
      seq: s,
      gen: s,
      video,
      at: 0,
    })
    bridgeRef.current?.beginHandshake(s, video.videoId, 0, true)
  }, [dataReady, send])

  const join = useCallback(async () => {
    setJoined(true)
    await connectJoin()
  }, [connectJoin])

  const leave = useCallback(() => {
    connectLeave()
    setJoined(false)
    setScreen('entry')
    setRemoteStream(null)
    setPlayback(emptyPlayback)
    setQueue([])
    setHandshakeSyncing(false)
    genRef.current = 0
    setPlaybackGen(0)
    bridgeRef.current = null
    clearSelectDraft()
  }, [connectLeave])

  const broadcast = useCallback(
    (msg: WireMessage) => {
      send(msg)
    },
    [send],
  )

  const playVideo = useCallback(
    (video: VideoItem) => {
      setScreen('watch')
      setRecent(pushRecentlyPlayed(video))
      setPlayback({ video, playing: false, position: 0, updatedAt: Date.now() })
      setHandshakeSyncing(true)

      // Do not start solo playback when the peer data channel is down.
      if (!dataReady) {
        pendingPlayRef.current = video
        return
      }

      const s = bumpSeq()
      const t = Date.now()
      lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, s)
      adoptGeneration(s)
      pendingPlayRef.current = null
      syncLog('send-prepare', { gen: s, videoId: video.videoId })
      broadcast({
        type: 'prepare',
        t,
        seq: s,
        gen: s,
        video,
        at: 0,
      })
      bridgeRef.current?.beginHandshake(s, video.videoId, 0, true)
    },
    [broadcast, dataReady],
  )

  const pausePlayback = useCallback(() => {
    const video = playbackRef.current.video
    if (!video) return
    const s = bumpSeq()
    const gen = genRef.current || s
    const t = Date.now()
    lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, s)
    const at = bridgeRef.current?.getCurrentTime() ?? playbackRef.current.position
    syncLog('send-pause', { gen, videoId: video.videoId, at })
    setPlayback((p) => ({ ...p, playing: false, position: at, updatedAt: t }))
    withRemoteSuppress(() => bridgeRef.current?.pause())
    broadcast({ type: 'pause', t, seq: s, gen, videoId: video.videoId, at })
  }, [broadcast])

  const resumePlayback = useCallback(() => {
    const video = playbackRef.current.video
    if (!video) return
    const s = bumpSeq()
    const gen = genRef.current || s
    const t = Date.now()
    lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, s)
    const at = bridgeRef.current?.getCurrentTime() ?? playbackRef.current.position
    syncLog('send-play', { gen, videoId: video.videoId, at })
    setPlayback((p) => ({ ...p, playing: true, position: at, updatedAt: t }))
    withRemoteSuppress(() => bridgeRef.current?.resume())
    broadcast({ type: 'play', t, seq: s, gen, videoId: video.videoId, at })
  }, [broadcast])

  const seekPlayback = useCallback(
    (at: number) => {
      const video = playbackRef.current.video
      if (!video) return
      const s = bumpSeq()
      const gen = genRef.current || s
      const t = Date.now()
      lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, s)
      syncLog('send-seek', { gen, videoId: video.videoId, at })
      setPlayback((p) => ({ ...p, position: at, updatedAt: t }))
      withRemoteSuppress(() => bridgeRef.current?.seek(at))
      broadcast({ type: 'seek', t, seq: s, gen, videoId: video.videoId, at })
    },
    [broadcast],
  )

  const nextTrack = useCallback(() => {
    const q = queueRef.current
    if (q.length === 0) {
      pausePlayback()
      return
    }
    const [head, ...rest] = q
    setQueue(rest)
    setPlayback({ video: head, playing: false, position: 0, updatedAt: Date.now() })
    setRecent(pushRecentlyPlayed(head))
    setHandshakeSyncing(true)
    if (!dataReady) {
      pendingPlayRef.current = head
      return
    }
    const s = bumpSeq()
    const t = Date.now()
    lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, s)
    adoptGeneration(s)
    syncLog('send-prepare', { gen: s, videoId: head.videoId, next: true })
    broadcast({
      type: 'prepare',
      t,
      seq: s,
      gen: s,
      video: head,
      at: 0,
      queue: rest,
    })
    bridgeRef.current?.beginHandshake(s, head.videoId, 0, true)
  }, [broadcast, dataReady, pausePlayback])

  const addToQueue = useCallback(
    (video: VideoItem) => {
      const item: QueueItem = {
        ...video,
        addedBy: 'you',
        queueId: newId('q'),
      }
      prefetchLyrics(video)
      setQueue((prev) => {
        const next = [...prev, item]
        const s = bumpSeq()
        broadcast({ type: 'queue-set', t: Date.now(), seq: s, queue: next })
        return next
      })
    },
    [broadcast],
  )

  const removeFromQueue = useCallback(
    (queueId: string) => {
      setQueue((prev) => {
        const next = prev.filter((q) => q.queueId !== queueId)
        const s = bumpSeq()
        broadcast({ type: 'queue-set', t: Date.now(), seq: s, queue: next })
        return next
      })
    },
    [broadcast],
  )

  const reorderQueue = useCallback(
    (from: number, to: number) => {
      setQueue((prev) => {
        if (from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev
        const next = [...prev]
        const [item] = next.splice(from, 1)
        next.splice(to, 0, item)
        const s = bumpSeq()
        broadcast({ type: 'queue-set', t: Date.now(), seq: s, queue: next })
        return next
      })
    },
    [broadcast],
  )

  const sendChatText = useCallback(
    (text: string) => {
      const message: ChatMessage = {
        id: newId('c'),
        kind: 'text',
        from: 'you',
        text,
        at: Date.now(),
      }
      setChat((prev) => [...prev, message])
      broadcast({ type: 'chat', t: message.at, message })
    },
    [broadcast],
  )

  const sendChatSong = useCallback(
    (video: VideoItem) => {
      const message: ChatMessage = {
        id: newId('c'),
        kind: 'song',
        from: 'you',
        video,
        at: Date.now(),
      }
      setChat((prev) => [...prev, message])
      broadcast({ type: 'chat', t: message.at, message })
    },
    [broadcast],
  )

  const clearUnread = useCallback(() => setUnreadChat(0), [])

  const reportLocalTime = useCallback(
    (at: number, playing: boolean, videoId: string | null) => {
      // Position only locally; do not let YT state flip authoritative playing via HB.
      setPlayback((p) => ({ ...p, position: at }))
      const gen = genRef.current
      if (!gen || !videoId) return
      broadcast({
        type: 'heartbeat',
        t: Date.now(),
        seq: seqRef.current,
        gen,
        videoId,
        at,
        playing,
      })
    },
    [broadcast],
  )

  // Kept for API compat; buffering must not drive peer pause/play.
  const reportBuffering = useCallback(() => {
    syncLog('local-buffering-noop', {})
  }, [])

  const reportReady = useCallback((at: number) => {
    syncLog('local-ready-noop', { at })
  }, [])

  const consumeRemoteCommand = useCallback(() => {
    setApplyRemoteCommand(null)
    setApplyingRemote(false)
  }, [])

  const registerPlayerBridge = useCallback((bridge: PlayerBridge | null) => {
    bridgeRef.current = bridge
  }, [])

  const broadcastPlayerReady = useCallback(
    (gen: number, videoId: string) => {
      syncLog('send-ready', { gen, videoId })
      broadcast({ type: 'player-ready', t: Date.now(), seq: gen, gen, videoId })
    },
    [broadcast],
  )

  const broadcastGo = useCallback(
    (gen: number, videoId: string, at: number) => {
      syncLog('send-go', { gen, videoId, at })
      broadcast({ type: 'go', t: Date.now(), seq: gen, gen, videoId, at })
    },
    [broadcast],
  )

  const broadcastGoAck = useCallback(
    (gen: number, videoId: string) => {
      broadcast({ type: 'go-ack', t: Date.now(), seq: gen, gen, videoId })
    },
    [broadcast],
  )

  const confirmPlaybackStarted = useCallback((videoId: string, at: number) => {
    setHandshakeSyncing(false)
    setPlayback((p) =>
      p.video?.videoId === videoId
        ? { ...p, playing: true, position: at, updatedAt: Date.now() }
        : p,
    )
    // Lyrics prefetch only after prepare/go handshake has started playback.
    const v = playbackRef.current.video
    if (v?.videoId === videoId) {
      prefetchLyrics(v)
    }
  }, [])

  const mediaReady = link.mediaOpen && Boolean(remoteStream)
  const partnerHere = dataReady
  // In sync once media+data are up, except during reconnect or song start handshake.
  const syncLabel: RoomContextValue['syncLabel'] =
    phase === 'reconnecting'
      ? 'Reconnecting'
      : !dataReady || !mediaReady || handshakeSyncing
        ? 'Syncing'
        : 'In sync'

  const value = useMemo<RoomContextValue>(
    () => ({
      roomCode,
      screen,
      setScreen,
      phase,
      role,
      error,
      partnerHere,
      dataReady,
      mediaReady,
      localStream,
      remoteStream,
      muted,
      cameraOff,
      playback,
      queue,
      recent,
      chat,
      unreadChat,
      syncLabel,
      applyingRemote,
      joined,
      join,
      leave,
      toggleMute,
      toggleCamera,
      playVideo,
      pausePlayback,
      resumePlayback,
      seekPlayback,
      nextTrack,
      addToQueue,
      removeFromQueue,
      reorderQueue,
      sendChatText,
      sendChatSong,
      clearUnread,
      reportLocalTime,
      reportBuffering,
      reportReady,
      applyRemoteCommand,
      consumeRemoteCommand,
      registerPlayerBridge,
      broadcastPlayerReady,
      broadcastGo,
      broadcastGoAck,
      confirmPlaybackStarted,
      playbackGen,
      suppressPlayerEventsRef,
    }),
    [
      roomCode,
      screen,
      phase,
      role,
      error,
      partnerHere,
      dataReady,
      mediaReady,
      localStream,
      remoteStream,
      muted,
      cameraOff,
      playback,
      queue,
      recent,
      chat,
      unreadChat,
      syncLabel,
      applyingRemote,
      joined,
      join,
      leave,
      toggleMute,
      toggleCamera,
      playVideo,
      pausePlayback,
      resumePlayback,
      seekPlayback,
      nextTrack,
      addToQueue,
      removeFromQueue,
      reorderQueue,
      sendChatText,
      sendChatSong,
      clearUnread,
      reportLocalTime,
      reportBuffering,
      reportReady,
      applyRemoteCommand,
      consumeRemoteCommand,
      registerPlayerBridge,
      broadcastPlayerReady,
      broadcastGo,
      broadcastGoAck,
      confirmPlaybackStarted,
      playbackGen,
    ],
  )

  void seq

  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>
}

export function useRoom() {
  const ctx = useContext(RoomContext)
  if (!ctx) throw new Error('useRoom must be used within RoomProvider')
  return ctx
}
