import { useEffect, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { VideoTile } from '../components/VideoTile'
import { usePlayerOptional } from '../context/PlayerContext'
import { useRoom } from '../context/RoomContext'
import { formatChatTime } from '../lib/format'

export function ChatScreen() {
  const room = useRoom()
  const player = usePlayerOptional()
  const [text, setText] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const currentTime = player?.currentTime ?? room.playback.position
  const duration =
    player?.duration || room.playback.video?.durationSec || 0
  const progress =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 40
  const playing = player?.status === 'playing' || room.playback.playing

  useEffect(() => {
    room.clearUnread()
  }, [room])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [room.chat.length])

  return (
    <div className="flex min-h-dvh w-full flex-col justify-between gap-gutter-md px-page-margin py-gutter-md landscape:flex-row">
      <header className="flex flex-col gap-gutter-sm landscape:w-2/5">
        {room.playback.video && (
          <div className="flex flex-col gap-gutter-xs rounded-md bg-surface-container p-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <img
                src={room.playback.video.thumbnail}
                alt=""
                className="h-10 w-10 shrink-0 rounded-sm object-cover"
              />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-title text-title-md text-on-surface">
                  {room.playback.video.title}
                </span>
                <span className="truncate font-label text-label-sm text-on-surface-variant">
                  {room.playback.video.channelTitle}
                </span>
              </div>
              <button
                type="button"
                aria-label={playing ? 'Pause music' : 'Play music'}
                onClick={() => {
                  if (playing) room.pausePlayback()
                  else room.resumePlayback()
                }}
                className="inline-flex min-h-touch-target min-w-touch-target shrink-0 items-center justify-center rounded-full text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-high"
              >
                <Icon
                  name={playing ? 'pause' : 'play_arrow'}
                  className="text-headline-md"
                  filled
                />
              </button>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-surface-container-highest">
              <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        <div
          aria-label="Video call"
          className="flex items-center justify-between gap-gutter-md rounded-lg bg-surface-container-low p-gutter-sm"
        >
          <div className="flex items-center gap-gutter-xs">
            <button
              type="button"
              aria-label="Toggle microphone"
              onClick={room.toggleMute}
              className={`inline-flex min-h-touch-target min-w-touch-target items-center justify-center rounded-full bg-surface-container-high transition-colors ${room.muted ? 'text-error' : 'text-on-surface'}`}
            >
              <Icon name={room.muted ? 'mic_off' : 'mic'} className="text-title-md" />
            </button>
            <button
              type="button"
              aria-label="Toggle camera"
              onClick={room.toggleCamera}
              className={`inline-flex min-h-touch-target min-w-touch-target items-center justify-center rounded-full bg-surface-container-high transition-colors ${room.cameraOff ? 'text-error' : 'text-on-surface'}`}
            >
              <Icon
                name={room.cameraOff ? 'videocam_off' : 'videocam'}
                className="text-title-md"
              />
            </button>
          </div>
          <div className="flex items-end gap-gutter-xs">
            <VideoTile stream={room.localStream} label="You" size="self-sm" muted mirror />
            <VideoTile stream={room.remoteStream} label="Partner" size="partner-lg" />
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col justify-end gap-gutter-md overflow-y-auto py-gutter-xs landscape:w-3/5">
        {room.chat.length === 0 && (
          <p className="text-center font-body text-body-md text-on-surface-variant">
            Say something while you watch
          </p>
        )}
        {room.chat.map((msg) => {
          const mine = msg.from === 'you'
          return (
            <div
              key={msg.id}
              className={`flex flex-col gap-gutter-xs ${mine ? 'items-end' : 'items-start'}`}
            >
              {msg.kind === 'text' ? (
                <div
                  className={`max-w-[80%] rounded-lg px-gutter-md py-gutter-sm ${
                    mine
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-surface-container-high text-on-surface'
                  }`}
                >
                  <p className="font-body text-body-lg">{msg.text}</p>
                </div>
              ) : (
                <article className="flex w-full max-w-[88%] items-center gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container p-gutter-sm">
                  <img
                    src={msg.video.thumbnail}
                    alt=""
                    className="h-12 w-12 shrink-0 rounded-sm object-cover"
                  />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <h3 className="truncate font-title text-title-md text-on-surface">
                      {msg.video.title}
                    </h3>
                    <p className="truncate font-body text-body-md text-on-surface-variant">
                      {msg.video.channelTitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => room.playVideo(msg.video)}
                    className="inline-flex min-h-touch-target shrink-0 items-center justify-center rounded-full bg-primary px-gutter-md font-label text-label-sm text-on-primary"
                  >
                    Play together
                  </button>
                </article>
              )}
              <span className="px-gutter-xs font-mono text-mono-sm tabular-nums text-on-surface-variant">
                {formatChatTime(msg.at)}
              </span>
            </div>
          )
        })}
        <div ref={bottomRef} />
      </main>

      <footer className="flex flex-col items-center gap-gutter-sm pb-gutter-xs landscape:absolute landscape:bottom-gutter-md landscape:right-page-margin landscape:w-[55%]">
        <div className="flex flex-wrap items-center justify-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => room.setScreen('watch')}
            className="inline-flex min-h-touch-target items-center justify-center gap-gutter-xs rounded-full bg-surface-container-high px-gutter-md font-label text-label-sm text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest"
          >
            <Icon name="smart_display" className="text-title-md text-primary" />
            Back to video
          </button>
          <button
            type="button"
            aria-label="Open lyrics"
            disabled={!room.playback.video}
            onClick={() => room.setScreen('lyrics')}
            className={
              room.playback.video
                ? 'inline-flex min-h-touch-target items-center justify-center rounded-full bg-surface-container-high px-gutter-md font-label text-label-sm text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest'
                : 'inline-flex min-h-touch-target items-center justify-center rounded-full bg-surface-container px-gutter-md font-label text-label-sm text-on-surface-variant opacity-50'
            }
          >
            Lyrics
          </button>
        </div>
        <form
          className="flex w-full items-center gap-gutter-sm"
          onSubmit={(e) => {
            e.preventDefault()
            const value = text.trim()
            if (!value) return
            room.sendChatText(value)
            setText('')
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">Message</span>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Message"
              className="min-h-touch-target w-full rounded-full border border-outline-variant bg-surface-container-high px-gutter-md font-body text-body-lg text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </label>
          <button
            type="submit"
            aria-label="Send message"
            className="inline-flex h-12 w-12 min-h-touch-target min-w-touch-target shrink-0 items-center justify-center rounded-full bg-primary text-on-primary transition-opacity duration-state-change ease-state-change hover:opacity-90"
          >
            <Icon name="arrow_upward" className="text-headline-md" />
          </button>
        </form>
      </footer>
    </div>
  )
}
