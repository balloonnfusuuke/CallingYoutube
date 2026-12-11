import { Peer, type DataConnection, type MediaConnection } from 'peerjs'
import { useCallback, useEffect, useRef, useState } from 'react'
import { guestPeerId, hostPeerId } from '../lib/roomCode'
import type { WireMessage } from '../lib/messages'
import { peerLog } from '../lib/peerLog'

export type ConnectionPhase =
  | 'idle'
  | 'joining'
  | 'waiting'
  | 'connected'
  | 'reconnecting'
  | 'full'
  | 'error'

export type LinkState = {
  role: 'host' | 'guest' | null
  dataOpen: boolean
  mediaOpen: boolean
  ice: string
  peerError: string | null
}

type Role = 'host' | 'guest'

type Options = {
  roomCode: string
  enabled: boolean
  onMessage: (msg: WireMessage) => void
  onRemoteStream: (stream: MediaStream | null) => void
}

const DEFAULT_ICE: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
]

async function getLocalStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
    },
    video: {
      facingMode: 'user',
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
  })
}

function openPeer(id: string, iceServers: RTCIceServer[]): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = new Peer(id, {
      debug: 1,
      config: {
        iceServers,
      },
    })
    let settled = false
    const onOpen = (assigned: string) => {
      if (settled) return
      settled = true
      cleanup()
      peerLog('info', 'peer.open', { id: assigned, requested: id })
      resolve(peer)
    }
    const onError = (err: Error & { type?: string }) => {
      peerLog('error', 'peer.error', { id, type: err.type, message: String(err) })
      // Only fail openPeer for ID claim failures; keep later errors on the live peer.
      if (!settled && (err.type === 'unavailable-id' || err.type === 'peer-unavailable' || err.type === 'network')) {
        settled = true
        cleanup()
        peer.destroy()
        reject(err)
      }
    }
    const cleanup = () => {
      peer.off('open', onOpen)
      peer.off('error', onError)
    }
    peer.on('open', onOpen)
    peer.on('error', onError)
  })
}

function wireIceLogging(call: MediaConnection, label: string, onIce: (state: string) => void) {
  const pc = call.peerConnection
  if (!pc) return
  const emit = () => {
    const ice = pc.iceConnectionState
    const conn = pc.connectionState
    peerLog('info', 'ice', { label, ice, connection: conn })
    onIce(`${ice}/${conn}`)
  }
  pc.addEventListener('iceconnectionstatechange', emit)
  pc.addEventListener('connectionstatechange', emit)
  emit()
}

export function useRoomConnection({
  roomCode,
  enabled,
  onMessage,
  onRemoteStream,
}: Options) {
  const [phase, setPhase] = useState<ConnectionPhase>('idle')
  const [role, setRole] = useState<Role | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [muted, setMuted] = useState(false)
  const [cameraOff, setCameraOff] = useState(false)
  const [link, setLink] = useState<LinkState>({
    role: null,
    dataOpen: false,
    mediaOpen: false,
    ice: 'new',
    peerError: null,
  })

  const peerRef = useRef<Peer | null>(null)
  const dataRef = useRef<DataConnection | null>(null)
  const mediaRef = useRef<MediaConnection | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const roleRef = useRef<Role | null>(null)
  const onMessageRef = useRef(onMessage)
  const onRemoteStreamRef = useRef(onRemoteStream)
  const pendingSendRef = useRef<WireMessage[]>([])
  const reconnectTimerRef = useRef<number | null>(null)
  const hostIdRef = useRef<string>('')
  const attachDataRef = useRef<(conn: DataConnection, nextRole: Role) => void>(() => {})
  const placeOutboundCallRef = useRef<
    (peer: Peer, targetId: string, stream: MediaStream) => void
  >(() => {})
  const scheduleGuestReconnectRef = useRef<() => void>(() => {})
  onMessageRef.current = onMessage
  onRemoteStreamRef.current = onRemoteStream

  const setLinkPatch = useCallback((patch: Partial<LinkState>) => {
    setLink((prev) => ({ ...prev, ...patch }))
  }, [])

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current != null) {
      window.clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
  }, [])

  const cleanup = useCallback(() => {
    peerLog('info', 'cleanup', {})
    clearReconnectTimer()
    dataRef.current?.close()
    dataRef.current = null
    mediaRef.current?.close()
    mediaRef.current = null
    peerRef.current?.destroy()
    peerRef.current = null
    localStreamRef.current?.getTracks().forEach((t) => t.stop())
    localStreamRef.current = null
    setLocalStream(null)
    onRemoteStreamRef.current(null)
    pendingSendRef.current = []
    setLink({
      role: null,
      dataOpen: false,
      mediaOpen: false,
      ice: 'new',
      peerError: null,
    })
  }, [clearReconnectTimer])

  const scheduleGuestReconnect = useCallback(() => {
    if (roleRef.current !== 'guest') return
    clearReconnectTimer()
    setPhase('reconnecting')
    setLinkPatch({ dataOpen: false, mediaOpen: false })
    peerLog('info', 'guest.reconnect-scheduled', {})
    reconnectTimerRef.current = window.setTimeout(() => {
      const peer = peerRef.current
      const stream = localStreamRef.current
      const hostId = hostIdRef.current
      if (!peer || peer.destroyed || !stream || !hostId) return
      peerLog('info', 'guest.reconnect-attempt', { hostId })
      try {
        if (!dataRef.current?.open) {
          const conn = peer.connect(hostId, { reliable: true })
          attachDataRef.current(conn, 'guest')
        }
        if (!mediaRef.current?.open) {
          mediaRef.current = null
          placeOutboundCallRef.current(peer, hostId, stream)
        }
      } catch (err) {
        peerLog('error', 'guest.reconnect-failed', { err: String(err) })
        scheduleGuestReconnectRef.current()
      }
    }, 1500)
  }, [clearReconnectTimer, setLinkPatch])
  scheduleGuestReconnectRef.current = scheduleGuestReconnect

  const flushPending = useCallback(() => {
    const conn = dataRef.current
    if (!conn?.open) return
    const queue = pendingSendRef.current
    pendingSendRef.current = []
    for (const msg of queue) {
      peerLog('info', 'data.flush', { type: msg.type })
      conn.send(msg)
    }
  }, [])

  const attachData = useCallback(
    (conn: DataConnection, nextRole: Role) => {
      if (dataRef.current && dataRef.current !== conn && dataRef.current.open) {
        peerLog('warn', 'data.reject-extra', { peer: conn.peer })
        conn.on('open', () => conn.close())
        return
      }
      dataRef.current = conn
      peerLog('info', 'data.attach', { peer: conn.peer, role: nextRole, open: conn.open })

      conn.on('data', (raw) => {
        try {
          const msg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as WireMessage
          peerLog('info', 'data.recv', { type: msg.type })
          onMessageRef.current(msg)
        } catch (err) {
          peerLog('warn', 'data.bad-payload', { err: String(err) })
        }
      })
      conn.on('close', () => {
        peerLog('warn', 'data.close', { peer: conn.peer })
        setLinkPatch({ dataOpen: false })
        setPhase((p) => (p === 'connected' ? 'reconnecting' : p))
        if (nextRole === 'guest') scheduleGuestReconnectRef.current()
      })
      conn.on('error', (err) => {
        peerLog('error', 'data.error', { message: String(err) })
        setLinkPatch({ peerError: String(err) })
      })

      const onOpen = () => {
        peerLog('info', 'data.open', { peer: conn.peer, role: nextRole })
        clearReconnectTimer()
        setLinkPatch({ dataOpen: true, role: nextRole })
        setPhase('connected')
        conn.send({ type: 'hello', role: nextRole, t: Date.now() } satisfies WireMessage)
        conn.send({ type: 'state-request', t: Date.now() } satisfies WireMessage)
        flushPending()
      }
      if (conn.open) onOpen()
      else conn.on('open', onOpen)
    },
    [clearReconnectTimer, flushPending, setLinkPatch],
  )
  attachDataRef.current = attachData

  /** Answer an inbound call only. Never call answer() on an outbound MediaConnection. */
  const answerInboundCall = useCallback(
    (call: MediaConnection) => {
      if (mediaRef.current && mediaRef.current !== call && mediaRef.current.open) {
        peerLog('warn', 'media.reject-extra-inbound', { peer: call.peer })
        call.close()
        return
      }
      mediaRef.current = call
      const stream = localStreamRef.current
      peerLog('info', 'media.answer', {
        peer: call.peer,
        hasLocalStream: Boolean(stream),
        audioTracks: stream?.getAudioTracks().length ?? 0,
        videoTracks: stream?.getVideoTracks().length ?? 0,
      })
      if (stream) call.answer(stream)
      else peerLog('error', 'media.answer-no-stream', {})

      wireIceLogging(call, 'inbound', (ice) => {
        setLinkPatch({ ice })
        if (ice.startsWith('failed')) {
          peerLog('warn', 'ice.failed', { ice, direction: 'inbound' })
          setLinkPatch({ mediaOpen: false, peerError: `ICE ${ice}` })
        }
      })

      call.on('stream', (remote) => {
        peerLog('info', 'media.remote-stream', {
          peer: call.peer,
          audio: remote.getAudioTracks().length,
          video: remote.getVideoTracks().length,
        })
        onRemoteStreamRef.current(remote)
        setLinkPatch({ mediaOpen: true })
        setPhase('connected')
      })
      call.on('close', () => {
        peerLog('warn', 'media.close', { peer: call.peer })
        setLinkPatch({ mediaOpen: false })
        onRemoteStreamRef.current(null)
      })
      call.on('error', (err) => {
        peerLog('error', 'media.error', { message: String(err) })
        setLinkPatch({ peerError: String(err) })
      })
    },
    [setLinkPatch],
  )

  /** Guest places a single outbound call; listen for remote stream without answering. */
  const placeOutboundCall = useCallback(
    (peer: Peer, targetId: string, stream: MediaStream) => {
      if (mediaRef.current?.open) {
        peerLog('warn', 'media.skip-outbound-already-open', {})
        return
      }
      peerLog('info', 'media.call', { targetId })
      const call = peer.call(targetId, stream)
      if (!call) {
        peerLog('error', 'media.call-failed', { targetId })
        scheduleGuestReconnectRef.current()
        return
      }
      mediaRef.current = call
      wireIceLogging(call, 'outbound', (ice) => {
        setLinkPatch({ ice })
        if (ice.startsWith('failed') || ice.startsWith('disconnected')) {
          peerLog('warn', 'ice.bad', { ice, direction: 'outbound' })
        }
      })
      call.on('stream', (remote) => {
        peerLog('info', 'media.remote-stream', {
          peer: call.peer,
          audio: remote.getAudioTracks().length,
          video: remote.getVideoTracks().length,
          direction: 'outbound',
        })
        onRemoteStreamRef.current(remote)
        setLinkPatch({ mediaOpen: true })
        setPhase('connected')
      })
      call.on('close', () => {
        peerLog('warn', 'media.close', { peer: call.peer, direction: 'outbound' })
        setLinkPatch({ mediaOpen: false })
        onRemoteStreamRef.current(null)
        scheduleGuestReconnectRef.current()
      })
      call.on('error', (err) => {
        peerLog('error', 'media.error', { message: String(err), direction: 'outbound' })
        setLinkPatch({ peerError: String(err) })
        scheduleGuestReconnectRef.current()
      })
    },
    [setLinkPatch],
  )
  placeOutboundCallRef.current = placeOutboundCall

  const join = useCallback(async () => {
    if (!roomCode) return
    setPhase('joining')
    setError(null)
    cleanup()

    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new Ctx()
      await ctx.resume()
      void ctx.close()
    } catch {
      /* optional unlock */
    }

    let stream: MediaStream
    try {
      stream = await getLocalStream()
      peerLog('info', 'media.local-stream', {
        audio: stream.getAudioTracks().length,
        video: stream.getVideoTracks().length,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera/mic permission denied')
      setPhase('error')
      return
    }
    localStreamRef.current = stream
    setLocalStream(stream)

    const hostId = hostPeerId(roomCode)
    const guestId = guestPeerId(roomCode)
    peerLog('info', 'join.start', { roomCode, hostId, guestId })

    // Optional TURN from short-lived credentials endpoint (if configured).
    let iceServers = DEFAULT_ICE
    try {
      const res = await fetch('/api/turn')
      if (res.ok) {
        const json = (await res.json()) as { iceServers?: RTCIceServer[] }
        if (json.iceServers?.length) {
          iceServers = json.iceServers
          peerLog('info', 'ice.turn-loaded', { count: iceServers.length })
        }
      }
    } catch {
      peerLog('info', 'ice.stun-only', {})
    }

    try {
      let peer: Peer
      let nextRole: Role = 'host'
      try {
        peer = await openPeer(hostId, iceServers)
        peerLog('info', 'role.host', { hostId })
      } catch (hostErr) {
        peerLog('warn', 'role.host-taken', { err: String(hostErr) })
        try {
          peer = await openPeer(guestId, iceServers)
          nextRole = 'guest'
          peerLog('info', 'role.guest', { guestId })
        } catch {
          setPhase('full')
          stream.getTracks().forEach((t) => t.stop())
          localStreamRef.current = null
          setLocalStream(null)
          return
        }
      }

      peerRef.current = peer
      roleRef.current = nextRole
      hostIdRef.current = hostId
      setRole(nextRole)
      setLinkPatch({ role: nextRole })

      peer.on('connection', (conn) => {
        peerLog('info', 'peer.connection', { from: conn.peer, role: nextRole })
        attachData(conn, nextRole)
      })

      // Only the host answers inbound media. Guest never answers (guest is caller).
      peer.on('call', (call) => {
        peerLog('info', 'peer.call-inbound', { from: call.peer, role: nextRole })
        if (nextRole !== 'host') {
          peerLog('warn', 'media.guest-ignores-inbound', { from: call.peer })
          call.close()
          return
        }
        answerInboundCall(call)
      })

      peer.on('disconnected', () => {
        peerLog('warn', 'peer.disconnected', {})
        setPhase('reconnecting')
        setLinkPatch({ dataOpen: false, mediaOpen: false })
        try {
          peer.reconnect()
        } catch {
          /* ignore */
        }
        if (nextRole === 'guest') scheduleGuestReconnectRef.current()
      })

      peer.on('error', (err: Error & { type?: string }) => {
        peerLog('error', 'peer.live-error', { type: err.type, message: String(err) })
        setLinkPatch({ peerError: `${err.type ?? 'error'}: ${String(err)}` })
        if (err.type === 'network' || err.type === 'server-error') {
          setPhase('reconnecting')
          if (nextRole === 'guest') scheduleGuestReconnectRef.current()
        }
      })

      if (nextRole === 'host') {
        setPhase('waiting')
      } else {
        // Guest: data connect first, then a single outbound media call.
        const conn = peer.connect(hostId, { reliable: true })
        attachData(conn, nextRole)
        // Place call after a tick so local stream tracks are live.
        window.setTimeout(() => {
          if (localStreamRef.current) {
            placeOutboundCall(peer, hostId, localStreamRef.current)
          }
        }, 100)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join')
      setPhase('error')
    }
  }, [
    answerInboundCall,
    attachData,
    cleanup,
    placeOutboundCall,
    roomCode,
    setLinkPatch,
  ])

  const send = useCallback((msg: WireMessage) => {
    const conn = dataRef.current
    if (!conn?.open) {
      peerLog('warn', 'data.send-queued', { type: msg.type })
      pendingSendRef.current.push(msg)
      return false
    }
    conn.send(msg)
    peerLog('info', 'data.send', { type: msg.type })
    return true
  }, [])

  const leave = useCallback(() => {
    cleanup()
    setPhase('idle')
    setRole(null)
    roleRef.current = null
  }, [cleanup])

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current
    if (!stream) return
    const next = !muted
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next
    })
    setMuted(next)
  }, [muted])

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current
    if (!stream) return
    const next = !cameraOff
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next
    })
    setCameraOff(next)
  }, [cameraOff])

  useEffect(() => {
    if (!enabled) return
    const onVis = () => {
      if (document.visibilityState === 'visible' && dataRef.current?.open) {
        send({ type: 'state-request', t: Date.now() })
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [enabled, send])

  useEffect(() => () => cleanup(), [cleanup])

  const dataReady = link.dataOpen

  return {
    phase,
    role,
    error,
    localStream,
    muted,
    cameraOff,
    link,
    dataReady,
    join,
    leave,
    send,
    toggleMute,
    toggleCamera,
  }
}
