import { useEffect, useRef, useState } from 'react'
import { loadYouTubeApi } from '../lib/youtubeApi'

export type PlayerStatus = 'idle' | 'ready' | 'playing' | 'paused' | 'buffering' | 'ended'

type Options = {
  onReady?: () => void
  onStateChange?: (status: PlayerStatus, player: YT.Player) => void
  onError?: (code: number) => void
}

export function useYouTubePlayer(elementId: string, options: Options = {}) {
  const playerRef = useRef<YT.Player | null>(null)
  const [status, setStatus] = useState<PlayerStatus>('idle')
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const optionsRef = useRef(options)
  optionsRef.current = options

  useEffect(() => {
    let cancelled = false
    let poll: number | undefined

    loadYouTubeApi().then(() => {
      if (cancelled || playerRef.current) return
      const el = document.getElementById(elementId)
      if (!el) return

      playerRef.current = new YT.Player(elementId, {
        width: '100%',
        height: '100%',
        playerVars: {
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            setStatus('ready')
            optionsRef.current.onReady?.()
          },
          onStateChange: (e) => {
            const player = playerRef.current
            if (!player) return
            let next: PlayerStatus = 'ready'
            if (e.data === YT.PlayerState.PLAYING) next = 'playing'
            else if (e.data === YT.PlayerState.PAUSED) next = 'paused'
            else if (e.data === YT.PlayerState.BUFFERING) next = 'buffering'
            else if (e.data === YT.PlayerState.ENDED) next = 'ended'
            else if (e.data === YT.PlayerState.CUED) next = 'paused'
            setStatus(next)
            optionsRef.current.onStateChange?.(next, player)
          },
          onError: (e) => optionsRef.current.onError?.(e.data),
        },
      })

      poll = window.setInterval(() => {
        const p = playerRef.current
        if (!p || typeof p.getCurrentTime !== 'function') return
        try {
          setCurrentTime(p.getCurrentTime() || 0)
          setDuration(p.getDuration() || 0)
        } catch {
          /* player mid-destroy */
        }
      }, 250)
    })

    return () => {
      cancelled = true
      if (poll) window.clearInterval(poll)
      try {
        playerRef.current?.destroy()
      } catch {
        /* ignore */
      }
      playerRef.current = null
    }
  }, [elementId])

  return { playerRef, status, currentTime, duration, setStatus }
}
