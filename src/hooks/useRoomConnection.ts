import { Peer, type DataConnection, type MediaConnection } from 'peerjs'
import { useCallback, useEffect, useRef, useState } from 'react'
import { guestPeerId, hostPeerId } from '../lib/roomCode'
import type { WireMessage } from '../lib/messages'

export type ConnectionPhase =
  | 'idle'
  | 'joining'
  | 'waiting'
  | 'connected'
  | 'reconnecting'
  | 'full'
  | 'error'

type Role = 'host' | 'guest'

type Options = {
  roomCode: string
  enabled: boolean
  onMessage: (msg: WireMessage) => void
  onRemoteStream: (stream: MediaStream | null) => void
}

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

function openPeer(id: string): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = new Peer(id, { debug: 0 })
    const onOpen = () => {
      cleanup()
      resolve(peer)
    }
    const onError = (err: Error) => {
      cleanup()
      peer.destroy()
      reject(err)
    }
    const cleanup = () => {
      peer.off('open', onOpen)
      peer.off('error', onError)
    }
    peer.on('open', onOpen)
    peer.on('error', onError)
  })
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

  const peerRef = useRef<Peer | null>(null)
  const dataRef = useRef<DataConnection | null>(null)
  const mediaRef = useRef<MediaConnection | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const roleRef = useRef<Role | null>(null)
  const onMessageRef = useRef(onMessage)
  const onRemoteStreamRef = useRef(onRemoteStream)
  onMessageRef.current = onMessage
  onRemoteStreamRef.current = onRemoteStream

  const cleanup = useCallback(() => {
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
  }, [])

  const attachData = useCallback((conn: DataConnection, nextRole: Role) => {
    if (dataRef.current?.open && dataRef.current !== conn) {
      conn.on('open', () => conn.close())
      return
    }
    dataRef.current = conn
    conn.on('data', (raw) => {
      try {
        const msg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as WireMessage
        onMessageRef.current(msg)
      } catch {
        /* ignore */
      }
    })
    conn.on('close', () => {
      setPhase((p) => (p === 'connected' ? 'reconnecting' : p))
      onRemoteStreamRef.current(null)
    })
    const onOpen = () => {
      setPhase('connected')
      conn.send({ type: 'hello', role: nextRole, t: Date.now() } satisfies WireMessage)
      conn.send({ type: 'state-request', t: Date.now() } satisfies WireMessage)
    }
    if (conn.open) onOpen()
    else conn.on('open', onOpen)
  }, [])

  const attachMedia = useCallback((call: MediaConnection) => {
    mediaRef.current = call
    const stream = localStreamRef.current
    if (stream) call.answer(stream)
    call.on('stream', (remote) => {
      onRemoteStreamRef.current(remote)
      setPhase('connected')
    })
    call.on('close', () => onRemoteStreamRef.current(null))
  }, [])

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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera/mic permission denied')
      setPhase('error')
      return
    }
    localStreamRef.current = stream
    setLocalStream(stream)

    const hostId = hostPeerId(roomCode)
    const guestId = guestPeerId(roomCode)

    try {
      let peer: Peer
      let nextRole: Role = 'host'
      try {
        peer = await openPeer(hostId)
      } catch {
        try {
          peer = await openPeer(guestId)
          nextRole = 'guest'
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
      setRole(nextRole)

      peer.on('connection', (conn) => {
        attachData(conn, nextRole)
        if (nextRole === 'host' && localStreamRef.current) {
          conn.on('open', () => {
            if (!mediaRef.current || mediaRef.current.open === false) {
              const call = peer.call(conn.peer, localStreamRef.current!)
              attachMedia(call)
            }
          })
        }
      })

      peer.on('call', (call) => {
        if (mediaRef.current?.open) {
          call.close()
          return
        }
        attachMedia(call)
      })

      peer.on('disconnected', () => {
        setPhase('reconnecting')
        try {
          peer.reconnect()
        } catch {
          /* ignore */
        }
      })

      peer.on('error', (err) => {
        setError(String(err))
      })

      if (nextRole === 'host') {
        setPhase('waiting')
      } else {
        const conn = peer.connect(hostId, { reliable: true })
        attachData(conn, nextRole)
        const call = peer.call(hostId, stream)
        attachMedia(call)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join')
      setPhase('error')
    }
  }, [attachData, attachMedia, cleanup, roomCode])

  const send = useCallback((msg: WireMessage) => {
    const conn = dataRef.current
    if (!conn?.open) return false
    conn.send(msg)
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

  return {
    phase,
    role,
    error,
    localStream,
    muted,
    cameraOff,
    join,
    leave,
    send,
    toggleMute,
    toggleCamera,
  }
}
