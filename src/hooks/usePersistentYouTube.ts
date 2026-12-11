import { useCallback, useEffect, useRef, useState } from 'react'
import { loadYouTubeApi } from '../lib/youtubeApi'

export type PlayerStatus = 'idle' | 'ready' | 'playing' | 'paused' | 'buffering' | 'ended' | 'cued'

const PLAYER_ELEMENT_ID = 'wt-yt-player'

type Options = {
  enabled: boolean
  onStateChange?: (status: PlayerStatus, player: YT.Player) => void
  onError?: (code: number) => void
}

/**
 * Creates one YT.Player for the room lifetime. Does not destroy on screen changes.
 * Destroy only when `enabled` becomes false (leave room).
 */
export function usePersistentYouTube({ enabled, onStateChange, onError }: Options) {
  const playerRef = useRef<YT.Player | null>(null)
  const [status, setStatus] = useState<PlayerStatus>('idle')
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [apiReady, setApiReady] = useState(false)
  const [qualityNote, setQualityNote] = useState<string>('untested')
  const optionsRef = useRef({ onStateChange, onError })
  optionsRef.current = { onStateChange, onError }
  const suppressRef = useRef(false)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false

    loadYouTubeApi().then(() => {
      if (cancelled) return
      setApiReady(true)
    })

    return () => {
      cancelled = true
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled || !apiReady || playerRef.current) return
    let cancelled = false
    let pollEl: number | undefined
    let timePoll: number | undefined

    const tryCreate = () => {
      if (cancelled || playerRef.current) return
      const el = document.getElementById(PLAYER_ELEMENT_ID)
      if (!el) {
        pollEl = window.setTimeout(tryCreate, 50)
        return
      }

    const player = new YT.Player(PLAYER_ELEMENT_ID, {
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
        },
        onStateChange: (e) => {
          const p = playerRef.current
          if (!p) return
          let next: PlayerStatus = 'ready'
          if (e.data === YT.PlayerState.PLAYING) next = 'playing'
          else if (e.data === YT.PlayerState.PAUSED) next = 'paused'
          else if (e.data === YT.PlayerState.BUFFERING) next = 'buffering'
          else if (e.data === YT.PlayerState.ENDED) next = 'ended'
          else if (e.data === YT.PlayerState.CUED) next = 'cued'
          setStatus(next)
          if (!suppressRef.current) {
            optionsRef.current.onStateChange?.(next, p)
          }
        },
        onError: (e) => optionsRef.current.onError?.(e.data),
      },
    })
    playerRef.current = player

      timePoll = window.setInterval(() => {
        const p = playerRef.current
        if (!p || typeof p.getCurrentTime !== 'function') return
        try {
          setCurrentTime(p.getCurrentTime() || 0)
          setDuration(p.getDuration() || 0)
        } catch {
          /* mid-destroy */
        }
      }, 250)
    }

    tryCreate()

    return () => {
      cancelled = true
      if (pollEl) window.clearTimeout(pollEl)
      if (timePoll) window.clearInterval(timePoll)
      try {
        playerRef.current?.destroy()
      } catch {
        /* ignore */
      }
      playerRef.current = null
      setStatus('idle')
    }
  }, [enabled, apiReady])

  const withSuppress = useCallback((fn: (p: YT.Player) => void, ms = 400) => {
    const p = playerRef.current
    if (!p) return
    suppressRef.current = true
    try {
      fn(p)
    } catch {
      /* ignore */
    }
    window.setTimeout(() => {
      suppressRef.current = false
    }, ms)
  }, [])

  const cueVideo = useCallback(
    (videoId: string, startSeconds = 0) => {
      withSuppress((p) => {
        if (typeof p.cueVideoById === 'function') {
          p.cueVideoById({ videoId, startSeconds })
        } else {
          p.loadVideoById({ videoId, startSeconds })
          p.pauseVideo()
        }
        trySetLowQuality(p, setQualityNote)
      }, 600)
    },
    [withSuppress],
  )

  const startPlayback = useCallback(
    (at = 0) => {
      withSuppress((p) => {
        if (at > 0) p.seekTo(at, true)
        trySetLowQuality(p, setQualityNote)
        p.playVideo()
        window.setTimeout(() => {
          tryUpgradeQuality(p, setQualityNote)
        }, 2500)
      })
    },
    [withSuppress],
  )

  const pause = useCallback(() => {
    withSuppress((p) => p.pauseVideo())
  }, [withSuppress])

  const resume = useCallback(() => {
    withSuppress((p) => p.playVideo())
  }, [withSuppress])

  const seek = useCallback(
    (at: number) => {
      withSuppress((p) => p.seekTo(at, true))
    },
    [withSuppress],
  )

  const stop = useCallback(() => {
    withSuppress((p) => p.stopVideo())
  }, [withSuppress])

  return {
    playerRef,
    status,
    currentTime,
    duration,
    qualityNote,
    suppressRef,
    cueVideo,
    startPlayback,
    pause,
    resume,
    seek,
    stop,
    withSuppress,
    playerElementId: PLAYER_ELEMENT_ID,
  }
}

function trySetLowQuality(
  player: YT.Player,
  setNote: (s: string) => void,
) {
  try {
    const before =
      typeof player.getPlaybackQuality === 'function'
        ? player.getPlaybackQuality()
        : 'unknown'
    if (typeof player.setPlaybackQuality === 'function') {
      player.setPlaybackQuality('small')
    }
    window.setTimeout(() => {
      try {
        const after =
          typeof player.getPlaybackQuality === 'function'
            ? player.getPlaybackQuality()
            : 'unknown'
        if (after === 'small' || after === 'medium') {
          setNote(`applied (${before}→${after})`)
        } else {
          setNote(`ignored by YouTube (was ${before}, now ${after})`)
        }
      } catch {
        setNote('check failed')
      }
    }, 800)
  } catch {
    setNote('setPlaybackQuality threw')
  }
}

function tryUpgradeQuality(
  player: YT.Player,
  setNote: (s: string) => void,
) {
  try {
    if (typeof player.setPlaybackQuality === 'function') {
      player.setPlaybackQuality('default')
    }
    window.setTimeout(() => {
      try {
        const q =
          typeof player.getPlaybackQuality === 'function'
            ? player.getPlaybackQuality()
            : 'unknown'
        setNote(`upgraded→${q}`)
      } catch {
        /* ignore */
      }
    }, 500)
  } catch {
    /* ignore */
  }
}
