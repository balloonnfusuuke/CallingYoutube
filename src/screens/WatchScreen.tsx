import { useEffect, useRef } from 'react'
import { ControlBar } from '../components/ControlBar'
import { Icon } from '../components/Icon'
import { VideoTile } from '../components/VideoTile'
import { useRoom } from '../context/RoomContext'
import { formatClock, formatRemaining } from '../lib/format'
import { useYouTubePlayer } from '../hooks/useYouTubePlayer'
import type { WireMessage } from '../lib/messages'

const PLAYER_ID = 'wt-yt-player'

export function WatchScreen() {
  const room = useRoom()
  const {
    playback,
    queue,
    localStream,
    remoteStream,
    muted,
    cameraOff,
    syncLabel,
    unreadChat,
    phase,
    leave,
    toggleMute,
    toggleCamera,
    pausePlayback,
    resumePlayback,
    nextTrack,
    seekPlayback,
    setScreen,
    reportLocalTime,
    reportBuffering,
    reportReady,
    applyRemoteCommand,
    consumeRemoteCommand,
  } = room

  const suppressRef = useRef(false)
  const lastHeartbeat = useRef(0)
  const videoId = playback.video?.videoId ?? null

  const { playerRef, status, currentTime, duration } = useYouTubePlayer(PLAYER_ID, {
    onStateChange: (next, player) => {
      if (suppressRef.current) return
      if (next === 'buffering') {
        reportBuffering()
        return
      }
      if (next === 'playing') {
        reportReady(player.getCurrentTime() || 0)
      }
      if (next === 'ended') {
        nextTrack()
      }
    },
  })

  useEffect(() => {
    const player = playerRef.current
    if (!player || !videoId || typeof player.loadVideoById !== 'function') return
    suppressRef.current = true
    try {
      player.loadVideoById({ videoId, startSeconds: playback.position || 0 })
      if (playback.playing) player.playVideo()
      else player.pauseVideo()
    } catch {
      /* player not ready */
    }
    window.setTimeout(() => {
      suppressRef.current = false
    }, 400)
    // only when video identity changes from local play
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId])

  useEffect(() => {
    const msg = applyRemoteCommand
    if (!msg) return
    const player = playerRef.current
    if (!player || typeof player.seekTo !== 'function') {
      consumeRemoteCommand()
      return
    }

    suppressRef.current = true
    applyWireToPlayer(msg, player)
    window.setTimeout(() => {
      suppressRef.current = false
      consumeRemoteCommand()
    }, 350)
  }, [applyRemoteCommand, consumeRemoteCommand, playerRef])

  useEffect(() => {
    if (status !== 'playing' && status !== 'paused') return
    const now = Date.now()
    if (now - lastHeartbeat.current < 2000) return
    lastHeartbeat.current = now
    reportLocalTime(currentTime, status === 'playing', videoId)
  }, [currentTime, reportLocalTime, status, videoId])

  useEffect(() => {
    const msg = applyRemoteCommand
    if (!msg || msg.type !== 'heartbeat') return
    const player = playerRef.current
    if (!player || typeof player.getCurrentTime !== 'function') return
    if (!msg.videoId || msg.videoId !== videoId) return
    const local = player.getCurrentTime() || 0
    if (Math.abs(local - msg.at) > 1.5) {
      suppressRef.current = true
      player.seekTo(msg.at, true)
      if (msg.playing) player.playVideo()
      else player.pauseVideo()
      window.setTimeout(() => {
        suppressRef.current = false
      }, 350)
    }
  }, [applyRemoteCommand, playerRef, videoId])

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0
  const playing = status === 'playing' || (playback.playing && status !== 'paused')

  if (!playback.video) {
    return (
      <div className="flex min-h-dvh flex-col px-page-margin py-gutter-xl">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={leave}
            className="inline-flex min-h-touch-target items-center justify-center rounded-full px-gutter-sm font-label text-label-sm text-on-surface-variant"
          >
            Leave
          </button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center">
          <article className="flex w-full flex-col items-center gap-gutter-md rounded-lg bg-surface-container p-gutter-lg text-center">
            <Icon name="play_circle" className="text-display-lg-mobile text-on-surface-variant" />
            <h2 className="font-headline text-headline-md text-on-surface">
              Nothing playing yet
            </h2>
            <button
              type="button"
              onClick={() => setScreen('select')}
              className="inline-flex min-h-touch-target items-center justify-center rounded-full bg-primary px-gutter-lg font-label text-label-lg text-on-primary"
            >
              Find something to watch
            </button>
          </article>
        </div>
        <ControlBar
          muted={muted}
          cameraOff={cameraOff}
          playing={false}
          unreadChat={unreadChat}
          onToggleMute={toggleMute}
          onToggleCamera={toggleCamera}
          onPlayPause={() => setScreen('select')}
          onNext={nextTrack}
          onSearch={() => setScreen('select')}
          onChat={() => setScreen('chat')}
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh w-full flex-col justify-between gap-gutter-sm pb-gutter-lg landscape:flex-row landscape:gap-0">
      <div className="flex flex-col gap-gutter-xs landscape:w-1/2 landscape:shrink-0">
        <div className="flex items-center justify-end px-page-margin pt-gutter-xs">
          <button
            type="button"
            onClick={leave}
            className="inline-flex min-h-touch-target items-center justify-center rounded-full px-gutter-sm font-label text-label-sm text-on-surface-variant transition-colors duration-state-change ease-state-change hover:text-on-surface"
          >
            Leave
          </button>
        </div>

        <div className="relative aspect-video w-full bg-surface-container">
          <div id={PLAYER_ID} className="absolute inset-0 h-full w-full" />
          {(phase === 'reconnecting' || phase === 'joining') && (
            <div className="absolute inset-x-page-margin top-gutter-sm z-20 flex justify-center">
              <span className="rounded-full bg-primary-container px-gutter-md py-gutter-xs font-label text-label-sm text-primary">
                Reconnecting...
              </span>
            </div>
          )}
          <div className="absolute bottom-gutter-sm right-gutter-sm z-10 flex items-end gap-gutter-xs">
            <VideoTile stream={localStream} label="You" size="self" muted mirror />
            <VideoTile stream={remoteStream} label="Your partner" size="partner" />
          </div>
        </div>

        <div className="flex flex-col gap-gutter-xs px-page-margin pt-gutter-xs">
          <button
            type="button"
            className="h-1 w-full overflow-hidden rounded-full bg-surface-container-highest"
            aria-label="Seek"
            onClick={(e) => {
              if (!duration) return
              const rect = e.currentTarget.getBoundingClientRect()
              const ratio = (e.clientX - rect.left) / rect.width
              seekPlayback(ratio * duration)
              const player = playerRef.current
              if (player) {
                suppressRef.current = true
                player.seekTo(ratio * duration, true)
                window.setTimeout(() => {
                  suppressRef.current = false
                }, 300)
              }
            }}
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${progress}%` }}
            />
          </button>
          <div className="flex items-center justify-between">
            <span className="font-mono text-mono-sm tabular-nums text-on-surface-variant">
              {formatClock(currentTime)}
            </span>
            <span className="font-mono text-mono-sm tabular-nums text-on-surface-variant">
              {formatRemaining(currentTime, duration)}
            </span>
          </div>
        </div>

        <main className="flex flex-col gap-gutter-md px-page-margin">
          <section className="flex min-w-0 flex-col gap-gutter-xs">
            <div className="flex items-center gap-gutter-sm">
              <h1 className="truncate font-headline text-headline-md text-on-surface">
                {playback.video.title}
              </h1>
              <span className="inline-flex shrink-0 items-center gap-gutter-xs">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${syncLabel === 'In sync' ? 'bg-primary' : 'bg-on-surface-variant'}`}
                  aria-hidden="true"
                />
                <span
                  className={`font-label text-label-sm ${syncLabel === 'In sync' ? 'text-primary' : 'text-on-surface-variant'}`}
                >
                  {syncLabel}
                </span>
              </span>
            </div>
            <p className="truncate font-body text-body-md text-on-surface-variant">
              {playback.video.channelTitle}
            </p>
          </section>

          <ControlBar
            muted={muted}
            cameraOff={cameraOff}
            playing={playing}
            unreadChat={unreadChat}
            onToggleMute={toggleMute}
            onToggleCamera={toggleCamera}
            onPlayPause={() => {
              if (playing) {
                pausePlayback()
                playerRef.current?.pauseVideo()
              } else {
                resumePlayback()
                playerRef.current?.playVideo()
              }
            }}
            onNext={nextTrack}
            onSearch={() => setScreen('select')}
            onChat={() => {
              room.clearUnread()
              setScreen('chat')
            }}
          />
        </main>
      </div>

      <footer className="flex flex-col gap-gutter-sm px-page-margin landscape:w-1/2 landscape:overflow-y-auto landscape:py-gutter-md">
        {phase === 'reconnecting' && (
          <article className="flex flex-col items-center gap-gutter-sm rounded-lg bg-surface-container p-gutter-md text-center">
            <div className="flex h-14 w-12 items-center justify-center rounded-md border border-outline bg-surface-container-low">
              <Icon name="person" className="text-headline-md text-on-surface-variant" />
            </div>
            <h2 className="font-headline text-headline-md text-on-surface">
              Your partner disconnected
            </h2>
            <p className="text-balance font-body text-body-md text-on-surface-variant">
              We will reconnect automatically when they are back
            </p>
            <span className="mt-gutter-xs rounded-full bg-primary-container px-gutter-md py-gutter-xs font-label text-label-sm text-primary">
              Reconnecting...
            </span>
          </article>
        )}

        <button
          type="button"
          onClick={() => setScreen('queue')}
          className="inline-flex min-h-touch-target items-center justify-between text-on-surface-variant transition-colors duration-state-change ease-state-change hover:text-on-surface"
        >
          <span className="font-label text-label-sm">Up next</span>
          <Icon name="chevron_right" className="text-title-md" />
        </button>

        <div className="flex flex-col gap-gutter-sm">
          {queue.slice(0, 2).map((item) => (
            <button
              key={item.queueId}
              type="button"
              onClick={() => setScreen('queue')}
              className="flex min-h-touch-target w-full items-center gap-gutter-md rounded-md bg-surface-container p-gutter-sm transition-colors duration-state-change ease-state-change hover:bg-surface-container-high"
            >
              <img
                src={item.thumbnail}
                alt=""
                className="h-12 w-12 shrink-0 rounded-sm object-cover"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-gutter-xs text-left">
                <h3 className="truncate font-title text-title-md text-on-surface">
                  {item.title}
                </h3>
                <p className="truncate font-body text-body-md text-on-surface-variant">
                  {item.channelTitle}
                </p>
              </div>
            </button>
          ))}

          <button
            type="button"
            onClick={() => setScreen('select')}
            className="flex min-h-touch-target w-full items-center gap-gutter-md rounded-md px-gutter-sm text-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-surface-container hover:text-on-surface"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-sm bg-surface-container">
              <Icon name="add" className="text-headline-md text-primary" />
            </span>
            <span className="font-label text-label-lg">Add a song</span>
          </button>
        </div>
      </footer>
    </div>
  )
}

function applyWireToPlayer(msg: WireMessage, player: YT.Player) {
  if (msg.type === 'load' || msg.type === 'next') {
    if (!msg.video) {
      player.stopVideo()
      return
    }
    player.loadVideoById({ videoId: msg.video.videoId, startSeconds: msg.at || 0 })
    if (msg.playing) player.playVideo()
    else player.pauseVideo()
    return
  }
  if (msg.type === 'play') {
    player.seekTo(msg.at, true)
    player.playVideo()
    return
  }
  if (msg.type === 'pause') {
    player.seekTo(msg.at, true)
    player.pauseVideo()
    return
  }
  if (msg.type === 'seek') {
    player.seekTo(msg.at, true)
    return
  }
  if (msg.type === 'buffering') {
    player.pauseVideo()
    return
  }
  if (msg.type === 'ready') {
    player.seekTo(msg.at, true)
    player.playVideo()
  }
}
