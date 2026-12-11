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
  type ChatMessage,
  type PlaybackState,
  type WireMessage,
} from '../lib/messages'
import type { QueueItem, VideoItem } from '../lib/search/types'
import {
  useRoomConnection,
  type ConnectionPhase,
} from '../hooks/useRoomConnection'

export type Screen = 'entry' | 'waiting' | 'watch' | 'select' | 'queue' | 'chat'

type RoomContextValue = {
  roomCode: string
  screen: Screen
  setScreen: (s: Screen) => void
  phase: ConnectionPhase
  role: 'host' | 'guest' | null
  error: string | null
  partnerHere: boolean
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
  const [partnerBuffering, setPartnerBuffering] = useState(false)

  const seqRef = useRef(0)
  const lastRemoteMetaRef = useRef({ t: 0, seq: 0 })
  const playbackRef = useRef(playback)
  const queueRef = useRef(queue)
  const screenRef = useRef(screen)
  playbackRef.current = playback
  queueRef.current = queue
  screenRef.current = screen

  const bumpSeq = () => {
    const next = seqRef.current + 1
    seqRef.current = next
    setSeq(next)
    return next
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
      lastRemoteMetaRef.current = { t: msg.t, seq: msg.seq }
      seqRef.current = Math.max(seqRef.current, msg.seq)
      setSeq(seqRef.current)
      setPlayback(msg.snapshot.playback)
      setQueue(msg.snapshot.queue)
      if (msg.snapshot.playback.video) {
        setApplyRemoteCommand({
          type: 'load',
          t: msg.t,
          seq: msg.seq,
          video: msg.snapshot.playback.video,
          at: msg.snapshot.playback.position,
          playing: msg.snapshot.playback.playing,
        })
        setApplyingRemote(true)
      }
      return
    }

    if (msg.type === 'buffering') {
      setPartnerBuffering(true)
      setApplyRemoteCommand(msg)
      setApplyingRemote(true)
      return
    }

    if (msg.type === 'ready') {
      setPartnerBuffering(false)
      setApplyRemoteCommand(msg)
      setApplyingRemote(true)
      return
    }

    if ('seq' in msg && 't' in msg) {
      const meta = { t: msg.t, seq: msg.seq }
      if (isNewer(meta, lastRemoteMetaRef.current)) {
        lastRemoteMetaRef.current = meta
      }
      seqRef.current = Math.max(seqRef.current, msg.seq)
      setSeq(seqRef.current)
    }

    if (msg.type === 'queue-set') {
      setQueue(
        msg.queue.map((item) => ({
          ...item,
          addedBy: item.addedBy === 'you' ? 'partner' : 'you',
        })),
      )
      return
    }

    if (msg.type === 'load' || msg.type === 'next') {
      if (msg.type === 'load') {
        setPlayback({
          video: msg.video,
          playing: msg.playing,
          position: msg.at,
          updatedAt: msg.t,
        })
        if (msg.video) {
          setRecent(pushRecentlyPlayed(msg.video))
        }
      } else {
        setPlayback({
          video: msg.video,
          playing: msg.playing,
          position: msg.at,
          updatedAt: msg.t,
        })
        setQueue(msg.queue)
        if (msg.video) setRecent(pushRecentlyPlayed(msg.video))
      }
      setApplyRemoteCommand(msg)
      setApplyingRemote(true)
      if (screenRef.current === 'waiting' || screenRef.current === 'entry') {
        setScreen('watch')
      }
      return
    }

    if (
      msg.type === 'play' ||
      msg.type === 'pause' ||
      msg.type === 'seek' ||
      msg.type === 'heartbeat'
    ) {
      const playing =
        msg.type === 'pause'
          ? false
          : msg.type === 'play'
            ? true
            : msg.type === 'heartbeat'
              ? msg.playing
              : playbackRef.current.playing
      setPlayback((prev) => {
        if (!prev.video || prev.video.videoId !== msg.videoId) return prev
        return {
          ...prev,
          playing,
          position: msg.at,
          updatedAt: msg.t,
        }
      })
      setApplyRemoteCommand(msg)
      setApplyingRemote(true)
    }
  }, [])

  const {
    phase,
    role,
    error,
    localStream,
    muted,
    cameraOff,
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

  useEffect(() => {
    if (!joined) return
    if (phase === 'waiting') setScreen('waiting')
    if (phase === 'connected') {
      setScreen((s) => (s === 'waiting' || s === 'entry' ? 'watch' : s))
    }
  }, [joined, phase])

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
  }, [connectLeave])

  const broadcast = useCallback(
    (msg: WireMessage) => {
      send(msg)
    },
    [send],
  )

  const playVideo = useCallback(
    (video: VideoItem) => {
      const s = bumpSeq()
      const t = Date.now()
      setPlayback({ video, playing: true, position: 0, updatedAt: t })
      setRecent(pushRecentlyPlayed(video))
      setScreen('watch')
      broadcast({
        type: 'load',
        t,
        seq: s,
        video,
        at: 0,
        playing: true,
      })
      setApplyRemoteCommand({
        type: 'load',
        t,
        seq: s,
        video,
        at: 0,
        playing: true,
      })
    },
    [broadcast],
  )

  const pausePlayback = useCallback(() => {
    const video = playbackRef.current.video
    if (!video) return
    const s = bumpSeq()
    const t = Date.now()
    const at = playbackRef.current.position
    setPlayback((p) => ({ ...p, playing: false, updatedAt: t }))
    broadcast({ type: 'pause', t, seq: s, videoId: video.videoId, at })
  }, [broadcast])

  const resumePlayback = useCallback(() => {
    const video = playbackRef.current.video
    if (!video) return
    const s = bumpSeq()
    const t = Date.now()
    const at = playbackRef.current.position
    setPlayback((p) => ({ ...p, playing: true, updatedAt: t }))
    broadcast({ type: 'play', t, seq: s, videoId: video.videoId, at })
  }, [broadcast])

  const seekPlayback = useCallback(
    (at: number) => {
      const video = playbackRef.current.video
      if (!video) return
      const s = bumpSeq()
      const t = Date.now()
      setPlayback((p) => ({ ...p, position: at, updatedAt: t }))
      broadcast({ type: 'seek', t, seq: s, videoId: video.videoId, at })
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
    const s = bumpSeq()
    const t = Date.now()
    setQueue(rest)
    setPlayback({ video: head, playing: true, position: 0, updatedAt: t })
    setRecent(pushRecentlyPlayed(head))
    broadcast({
      type: 'next',
      t,
      seq: s,
      video: head,
      queue: rest,
      at: 0,
      playing: true,
    })
    setApplyRemoteCommand({
      type: 'next',
      t,
      seq: s,
      video: head,
      queue: rest,
      at: 0,
      playing: true,
    })
  }, [broadcast, pausePlayback])

  const addToQueue = useCallback(
    (video: VideoItem) => {
      const item: QueueItem = {
        ...video,
        addedBy: 'you',
        queueId: newId('q'),
      }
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
      setPlayback((p) => ({ ...p, position: at, playing }))
      broadcast({
        type: 'heartbeat',
        t: Date.now(),
        seq: seqRef.current,
        videoId,
        at,
        playing,
      })
    },
    [broadcast],
  )

  const reportBuffering = useCallback(() => {
    broadcast({ type: 'buffering', t: Date.now(), seq: bumpSeq() })
  }, [broadcast])

  const reportReady = useCallback(
    (at: number) => {
      broadcast({ type: 'ready', t: Date.now(), seq: bumpSeq(), at })
    },
    [broadcast],
  )

  const consumeRemoteCommand = useCallback(() => {
    setApplyRemoteCommand(null)
    setApplyingRemote(false)
  }, [])

  const partnerHere = phase === 'connected' && Boolean(remoteStream)
  const syncLabel =
    phase === 'reconnecting'
      ? 'Reconnecting'
      : partnerBuffering || applyingRemote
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
    }),
    [
      roomCode,
      screen,
      phase,
      role,
      error,
      partnerHere,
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
    ],
  )

  // silence unused seq in render (kept for sync debugging)
  void seq

  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>
}

export function useRoom() {
  const ctx = useContext(RoomContext)
  if (!ctx) throw new Error('useRoom must be used within RoomProvider')
  return ctx
}
