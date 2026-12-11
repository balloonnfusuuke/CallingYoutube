import { useState } from 'react'
import { Icon } from '../components/Icon'
import { useRoom } from '../context/RoomContext'

export function QueueScreen() {
  const room = useRoom()
  const [dragFrom, setDragFrom] = useState<number | null>(null)

  return (
    <div className="flex min-h-dvh w-full flex-col justify-between gap-gutter-lg px-page-margin py-gutter-md">
      <header className="flex items-center gap-gutter-sm">
        <button
          type="button"
          aria-label="Back to watch screen"
          onClick={() => room.setScreen('watch')}
          className="inline-flex min-h-touch-target min-w-touch-target items-center justify-center rounded-full text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container"
        >
          <Icon name="arrow_back" className="text-headline-md" />
        </button>
        <h1 className="font-headline text-headline-md text-on-surface">Queue</h1>
      </header>

      <main className="flex flex-1 flex-col gap-gutter-lg overflow-y-auto">
        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-label text-label-sm text-on-surface-variant">Now playing</h2>
          {room.playback.video ? (
            <article className="flex items-center gap-gutter-md rounded-lg bg-surface-container p-gutter-md">
              <img
                src={room.playback.video.thumbnail}
                alt=""
                className="h-14 w-14 shrink-0 rounded-md object-cover"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-gutter-xs">
                <div className="flex items-center gap-gutter-sm">
                  <h3 className="truncate font-title text-title-md text-on-surface">
                    {room.playback.video.title}
                  </h3>
                  {room.playback.playing && (
                    <span className="inline-flex h-3.5 shrink-0 items-end gap-0.5" aria-hidden="true">
                      <span className="eq-bar-1 h-3.5 w-0.5 rounded-full bg-primary" />
                      <span className="eq-bar-2 h-3.5 w-0.5 rounded-full bg-primary" />
                      <span className="eq-bar-3 h-3.5 w-0.5 rounded-full bg-primary" />
                    </span>
                  )}
                </div>
                <p className="truncate font-body text-body-md text-on-surface-variant">
                  {room.playback.video.channelTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => room.setScreen('lyrics')}
                className="inline-flex min-h-touch-target shrink-0 items-center justify-center rounded-full bg-surface-container-high px-gutter-md font-label text-label-sm text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest"
              >
                Lyrics
              </button>
            </article>
          ) : (
            <p className="font-body text-body-md text-on-surface-variant">Nothing playing yet</p>
          )}
        </section>

        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-label text-label-sm text-on-surface-variant">Up next</h2>
          <div className="flex flex-col gap-gutter-sm">
            {room.queue.length === 0 && (
              <p className="font-body text-body-md text-on-surface-variant">Queue is empty</p>
            )}
            {room.queue.map((item, index) => (
              <article
                key={item.queueId}
                draggable
                onDragStart={() => setDragFrom(index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragFrom !== null) room.reorderQueue(dragFrom, index)
                  setDragFrom(null)
                }}
                className="flex items-center gap-gutter-sm rounded-md bg-surface-container p-gutter-sm"
              >
                <img
                  src={item.thumbnail}
                  alt=""
                  className="h-12 w-12 shrink-0 rounded-sm object-cover"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-gutter-xs">
                  <h3 className="truncate font-title text-title-md text-on-surface">
                    {item.title}
                  </h3>
                  <div className="flex items-center gap-gutter-sm">
                    <p className="truncate font-body text-body-md text-on-surface-variant">
                      {item.channelTitle}
                    </p>
                    {item.addedBy === 'partner' && (
                      <span className="inline-flex shrink-0 items-center gap-gutter-xs">
                        <span className="font-label text-label-sm text-primary">Partner</span>
                      </span>
                    )}
                    {item.addedBy === 'you' && (
                      <span className="font-label text-label-sm text-on-surface-variant">You</span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => room.removeFromQueue(item.queueId)}
                    className="inline-flex min-h-touch-target min-w-touch-target items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface"
                  >
                    <Icon name="close" className="text-title-md" />
                  </button>
                  <span
                    className="inline-flex min-h-touch-target min-w-touch-target cursor-grab items-center justify-center text-on-surface-variant"
                    aria-hidden="true"
                  >
                    <Icon name="drag_indicator" className="text-headline-md" />
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>

        {room.recent.length > 0 && (
          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-label text-label-sm text-on-surface-variant">
              Recently played together
            </h2>
            <div className="grid grid-cols-3 gap-gutter-sm">
              {room.recent.slice(0, 3).map((item) => (
                <button
                  key={item.videoId}
                  type="button"
                  onClick={() => room.playVideo(item)}
                  className="group flex flex-col gap-gutter-xs text-left"
                >
                  <img
                    src={item.thumbnail}
                    alt=""
                    className="aspect-square w-full rounded-md object-cover"
                  />
                  <span className="truncate font-label text-label-sm text-on-surface-variant group-hover:text-on-surface">
                    {item.title}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="pb-gutter-xs pt-gutter-xs">
        <button
          type="button"
          onClick={() => room.setScreen('select')}
          className="inline-flex min-h-touch-target w-full items-center justify-center gap-gutter-sm rounded-full bg-surface-container-high px-gutter-lg font-label text-label-lg text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest"
        >
          <Icon name="add" className="text-title-md text-primary" />
          Add a song
        </button>
      </footer>
    </div>
  )
}
