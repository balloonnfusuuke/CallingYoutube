import { useEffect, useMemo, useRef, useState } from 'react'
import { ControlBar } from '../components/ControlBar'
import { Icon } from '../components/Icon'
import { VideoTile } from '../components/VideoTile'
import { usePlayerOptional } from '../context/PlayerContext'
import { useRoom } from '../context/RoomContext'
import { ensureLyrics } from '../lib/lyrics/fetchLyrics'
import { activeLineIndex } from '../lib/lyrics/lrc'
import { looksJapanese } from '../lib/lyrics/parseTitle'
import type { LyricsPayload, LyricsStatus } from '../lib/lyrics/types'

function isTranslationDone(data: LyricsPayload) {
  return (
    data.translated ||
    data.translateSkipped ||
    data.lines.every((l) => !looksJapanese(l.text) || Boolean(l.translation))
  )
}

type LyricMode = 'both' | 'original' | 'english'

export function LyricsScreen() {
  const room = useRoom()
  const player = usePlayerOptional()
  const video = room.playback.video
  const duration = player?.duration || video?.durationSec || 0
  const playing =
    player?.status === 'playing' ||
    (room.playback.playing && player?.status !== 'paused')

  const [payload, setPayload] = useState<LyricsPayload | null>(null)
  const [status, setStatus] = useState<LyricsStatus>('idle')
  const [mode, setMode] = useState<LyricMode>('both')
  const [translateProgress, setTranslateProgress] = useState<string | null>(null)
  /** Lyric clock — polled only while this screen is mounted (≥250ms). */
  const [lyricTime, setLyricTime] = useState(0)
  const activeRef = useRef<HTMLButtonElement | null>(null)
  const listRef = useRef<HTMLElement | null>(null)
  const offsetRef = useRef(0)

  useEffect(() => {
    if (!video) {
      setPayload(null)
      setStatus('empty')
      return
    }
    let cancelled = false
    setStatus('loading')
    setTranslateProgress(null)
    void ensureLyrics(
      video,
      (done, total) => {
        if (cancelled) return
        if (total > 0 && done < total) {
          setTranslateProgress(`Translating… ${done}/${total}`)
        } else {
          setTranslateProgress(null)
        }
      },
      (data) => {
        if (cancelled || data.videoId !== video.videoId) return
        setPayload(data)
        offsetRef.current = data.offsetSec
        setStatus(data.source === 'none' || data.lines.length === 0 ? 'empty' : 'ready')
        if (data.translateSkipped) setMode('original')
        if (data.translated || data.translateSkipped) setTranslateProgress(null)
      },
    ).then((data) => {
      if (cancelled || data.videoId !== video.videoId) return
      setPayload(data)
      offsetRef.current = data.offsetSec
      if (data.translated || data.translateSkipped || isTranslationDone(data)) {
        setTranslateProgress(null)
      }
      setStatus(data.source === 'none' || data.lines.length === 0 ? 'empty' : 'ready')
    })
    return () => {
      cancelled = true
    }
  }, [video?.videoId])

  const playerClockRef = useRef(player)
  playerClockRef.current = player
  const fallbackPosRef = useRef(room.playback.position)
  fallbackPosRef.current = room.playback.position

  // Current-line clock only while Lyrics is visible (≥250ms). Does not touch RoomContext.
  useEffect(() => {
    const id = window.setInterval(() => {
      setLyricTime(playerClockRef.current?.currentTime ?? fallbackPosRef.current)
    }, 250)
    return () => window.clearInterval(id)
  }, [])

  const activeIdx = useMemo(() => {
    if (!payload?.lines.length) return -1
    return activeLineIndex(payload.lines, lyricTime, offsetRef.current)
  }, [payload, lyricTime])

  useEffect(() => {
    activeRef.current?.scrollIntoView({
      block: 'center',
      behavior: 'smooth',
    })
  }, [activeIdx])

  const progress = duration > 0 ? Math.min(100, (lyricTime / duration) * 100) : 0

  const onSeekLine = (at: number) => {
    room.seekPlayback(at)
    player?.seekLocal(at)
  }

  if (!video) {
    return (
      <div className="flex min-h-dvh flex-col px-page-margin py-gutter-md">
        <button
          type="button"
          aria-label="Back to watch screen"
          onClick={() => room.setScreen('watch')}
          className="inline-flex min-h-touch-target min-w-touch-target items-center justify-center self-start rounded-full text-on-surface"
        >
          <Icon name="arrow_back" className="text-headline-md" />
        </button>
        <div className="flex flex-1 items-center justify-center">
          <article className="flex w-full flex-col items-center gap-gutter-md rounded-lg bg-surface-container p-gutter-lg text-center">
            <Icon name="play_circle" className="text-display-lg-mobile text-on-surface-variant" />
            <h2 className="font-headline text-headline-md text-on-surface">
              Nothing playing yet
            </h2>
          </article>
        </div>
      </div>
    )
  }

  const showOriginal = mode === 'both' || mode === 'original'
  const showEnglish = mode === 'both' || mode === 'english'
  const canEnglish =
    payload &&
    !payload.translateSkipped &&
    payload.lines.some((l) => l.translation)

  return (
    <div className="flex min-h-dvh w-full flex-col justify-between gap-gutter-md px-page-margin py-gutter-md">
      <header className="flex flex-col gap-gutter-sm">
        <div className="flex items-center justify-between gap-gutter-md">
          <button
            type="button"
            onClick={() => room.setScreen('watch')}
            className="group flex min-w-0 flex-1 items-center gap-gutter-sm text-left"
            aria-label="Back to watch screen"
          >
            <img
              src={video.thumbnail}
              alt=""
              className="h-12 w-12 shrink-0 rounded-sm object-cover"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-gutter-xs">
              <div className="flex items-center gap-gutter-sm">
                <h1 className="truncate font-title text-title-md text-on-surface">
                  {payload?.trackName || video.title}
                </h1>
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${room.syncLabel === 'In sync' ? 'bg-primary' : 'bg-on-surface-variant'}`}
                  aria-hidden
                />
              </div>
              <p className="truncate font-body text-body-md text-on-surface-variant">
                {payload?.artistName || video.channelTitle}
              </p>
            </div>
          </button>
          <VideoTile stream={room.remoteStream} label="Your partner" size="lyrics" />
        </div>
        <button
          type="button"
          className="h-1 w-full overflow-hidden rounded-full bg-surface-container-highest"
          aria-label="Seek"
          onClick={(e) => {
            if (!duration) return
            const rect = e.currentTarget.getBoundingClientRect()
            const ratio = (e.clientX - rect.left) / rect.width
            onSeekLine(ratio * duration)
          }}
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
        </button>
      </header>

      <main
        ref={(el) => {
          listRef.current = el
        }}
        aria-label="Synced lyrics"
        className="flex flex-1 flex-col items-center gap-gutter-lg overflow-y-auto py-gutter-md text-center"
      >
        {status === 'loading' && (
          <p className="font-body text-body-md text-on-surface-variant">Loading lyrics…</p>
        )}
        {status === 'empty' && (
          <article className="flex w-full max-w-sm flex-col items-center gap-gutter-sm rounded-lg bg-surface-container p-gutter-lg text-center">
            <Icon name="lyrics" className="text-display-lg-mobile text-on-surface-variant" />
            <h2 className="font-headline text-headline-md text-on-surface">Lyrics not found</h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Playback continues without lyrics
            </p>
          </article>
        )}
        {status === 'ready' &&
          payload?.lines.map((line, i) => {
            const active = i === activeIdx
            const dist = Math.abs(i - activeIdx)
            const opacity =
              active ? 'opacity-100' : dist === 1 ? 'opacity-75' : 'opacity-55'
            return (
              <button
                key={`${line.at}-${i}`}
                type="button"
                ref={active ? activeRef : undefined}
                onClick={() => onSeekLine(line.at)}
                className={`flex w-full flex-col items-center ${active ? 'gap-gutter-sm py-gutter-xs' : 'gap-gutter-xs'} ${opacity}`}
              >
                {showOriginal && (
                  <span
                    className={
                      active
                        ? 'font-lyric text-lyric-active text-on-surface'
                        : 'font-lyric text-lyric-inactive text-on-surface'
                    }
                  >
                    {line.text || ' '}
                  </span>
                )}
                {showEnglish && (line.translation || mode === 'english') && (
                  <span
                    className={
                      active
                        ? 'font-body text-body-lg text-primary'
                        : 'font-body text-body-md text-on-surface'
                    }
                  >
                    {line.translation || (mode === 'english' ? line.text : '')}
                  </span>
                )}
              </button>
            )
          })}
      </main>

      <footer className="flex flex-col items-center gap-gutter-md pb-gutter-sm">
        {translateProgress && (
          <p className="font-label text-label-sm text-on-surface-variant">{translateProgress}</p>
        )}
        <div
          role="group"
          aria-label="Lyrics display"
          className="inline-flex items-center gap-gutter-xs rounded-full bg-surface-container p-gutter-xs"
        >
          {(
            [
              ['both', 'Both'],
              ['original', 'Original'],
              ['english', 'English'],
            ] as const
          ).map(([id, label]) => {
            const selected = mode === id
            const disabled = id === 'english' && !canEnglish && id !== mode
            return (
              <button
                key={id}
                type="button"
                disabled={disabled && id === 'english' && !canEnglish}
                onClick={() => setMode(id)}
                className={
                  selected
                    ? 'min-h-touch-target rounded-full bg-surface-container-highest px-gutter-md font-label text-label-sm text-on-surface transition-colors duration-state-change ease-state-change'
                    : 'min-h-touch-target rounded-full px-gutter-md font-label text-label-sm text-on-surface-variant transition-colors duration-state-change ease-state-change hover:text-on-surface'
                }
              >
                {label}
              </button>
            )
          })}
        </div>

        <ControlBar
          muted={room.muted}
          cameraOff={room.cameraOff}
          playing={Boolean(playing)}
          unreadChat={room.unreadChat}
          lyricsActive
          lyricsDisabled={!video}
          onToggleMute={room.toggleMute}
          onToggleCamera={room.toggleCamera}
          onPlayPause={() => {
            if (playing) room.pausePlayback()
            else room.resumePlayback()
          }}
          onNext={room.nextTrack}
          onSearch={() => room.setScreen('select')}
          onChat={() => {
            room.clearUnread()
            room.setScreen('chat')
          }}
          onLyrics={() => room.setScreen('lyrics')}
        />
      </footer>
    </div>
  )
}
