import { useEffect, useRef, useState } from 'react'
import { ControlBar } from '../components/ControlBar'
import { Icon } from '../components/Icon'
import { useRoom } from '../context/RoomContext'
import { searchVideos } from '../lib/search/client'
import type { SearchFilter, VideoItem } from '../lib/search/types'
import { loadSelectDraft, saveSelectDraft } from '../lib/selectDraft'

function PartnerAvatar({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream])
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className="h-full w-full object-cover"
      aria-label="Your partner"
    />
  )
}

const FILTERS: SearchFilter[] = ['all', 'music', 'videos', 'live']
const FILTER_LABEL: Record<SearchFilter, string> = {
  all: 'All',
  music: 'Music',
  videos: 'Videos',
  live: 'Live',
}

export function SelectScreen() {
  const room = useRoom()
  const initial = loadSelectDraft()
  const [query, setQuery] = useState(initial.query)
  const [filter, setFilter] = useState<SearchFilter>(initial.filter)
  const [results, setResults] = useState<VideoItem[]>(initial.results)
  const [searched, setSearched] = useState(initial.searched)
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<string | null>(initial.notice)
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set(initial.addedIds))

  useEffect(() => {
    saveSelectDraft({
      query,
      filter,
      results,
      searched,
      notice,
      addedIds: [...addedIds],
    })
  }, [query, filter, results, searched, notice, addedIds])

  const runSearch = async () => {
    const q = query.trim()
    if (!q) return
    setLoading(true)
    setSearched(true)
    try {
      const res = await searchVideos(q, filter)
      setResults(res.results)
      setNotice(res.fallback ? res.notice ?? 'Sample results' : null)
    } catch {
      setResults([])
      setNotice('Search unavailable')
    } finally {
      setLoading(false)
    }
  }

  const onQueue = (video: VideoItem) => {
    room.addToQueue(video)
    setAddedIds((prev) => new Set(prev).add(video.videoId))
  }

  return (
    <div className="flex min-h-dvh w-full flex-col justify-between gap-gutter-md px-page-margin py-gutter-md">
      <header className="flex items-center justify-between gap-gutter-sm">
        <div className="flex min-w-0 flex-1 items-center gap-gutter-sm">
          <button
            type="button"
            aria-label="Back to watch screen"
            onClick={() => room.setScreen('watch')}
            className="inline-flex min-h-touch-target min-w-touch-target shrink-0 items-center justify-center rounded-full text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container"
          >
            <Icon name="arrow_back" className="text-headline-md" />
          </button>
          <h1 className="truncate font-headline text-headline-md text-on-surface">
            Watch together
          </h1>
        </div>
        <div className="inline-flex shrink-0 items-center gap-gutter-sm rounded-full bg-surface-container p-gutter-xs pr-gutter-md">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-outline-variant bg-surface-container-high">
            {room.remoteStream ? (
              <PartnerAvatar stream={room.remoteStream} />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Icon name="person" className="text-title-md text-on-surface-variant" />
              </div>
            )}
          </div>
          <div className="inline-flex items-center gap-gutter-xs">
            <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
              <circle
                cx="4"
                cy="4"
                r="4"
                fill={room.partnerHere ? '#52C47B' : '#5F5E63'}
              />
            </svg>
            <span className="font-label text-label-sm text-on-surface">
              {room.partnerHere ? 'Here' : 'Away'}
            </span>
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-gutter-md overflow-y-auto">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void runSearch()
          }}
        >
          <label className="block w-full">
            <span className="sr-only">Search songs and videos</span>
            <div className="relative flex items-center">
              <Icon
                name="search"
                className="pointer-events-none absolute left-gutter-md text-on-surface-variant"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search songs and videos"
                enterKeyHint="search"
                className="min-h-touch-target w-full rounded-md border border-outline-variant bg-surface-container-high py-0 pl-12 pr-gutter-md font-body text-body-lg text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </label>
        </form>

        <div role="group" aria-label="Filter results" className="flex items-center gap-gutter-sm overflow-x-auto">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={
                filter === f
                  ? 'min-h-touch-target rounded-full bg-primary px-gutter-md font-label text-label-sm text-on-primary'
                  : 'min-h-touch-target rounded-full bg-surface-container px-gutter-md font-label text-label-sm text-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-surface-container-high hover:text-on-surface'
              }
            >
              {FILTER_LABEL[f]}
            </button>
          ))}
        </div>

        {notice && (
          <p className="font-label text-label-sm text-on-surface-variant">{notice}</p>
        )}

        {!searched && room.recent.length > 0 && (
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

        <section className="flex flex-col gap-gutter-sm">
          {searched && (
            <h2 className="font-label text-label-sm text-on-surface-variant">Results</h2>
          )}
          {loading && (
            <p className="font-body text-body-md text-on-surface-variant">Searching…</p>
          )}
          {searched && !loading && results.length === 0 && (
            <article className="flex flex-col items-center gap-gutter-sm rounded-lg bg-surface-container p-gutter-lg text-center">
              <Icon name="search" className="text-display-lg-mobile text-on-surface-variant" />
              <h2 className="font-headline text-headline-md text-on-surface">
                No results for '{query.trim()}'
              </h2>
              <p className="font-body text-body-md text-on-surface-variant">
                Try a different word
              </p>
            </article>
          )}
          <div className="flex flex-col gap-gutter-sm">
            {results.map((item) => {
              const playing = room.playback.video?.videoId === item.videoId
              const added = addedIds.has(item.videoId)
              return (
                <article
                  key={item.videoId}
                  className="flex items-center gap-gutter-sm rounded-md bg-surface-container p-gutter-sm"
                >
                  <img
                    src={item.thumbnail}
                    alt=""
                    className="aspect-video w-24 shrink-0 rounded-sm object-cover"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-gutter-xs">
                    <h3 className="line-clamp-2 font-title text-title-md text-on-surface">
                      {item.title}
                    </h3>
                    <p className="truncate font-label text-label-sm text-on-surface-variant">
                      {item.channelTitle}
                      {item.durationLabel ? ` · ${item.durationLabel}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col gap-gutter-xs">
                    {playing ? (
                      <span className="inline-flex min-h-touch-target items-center justify-center px-gutter-md font-label text-label-sm text-primary">
                        Playing
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => room.playVideo(item)}
                        className="inline-flex min-h-touch-target items-center justify-center rounded-full bg-primary px-gutter-md font-label text-label-sm text-on-primary transition-opacity duration-state-change ease-state-change hover:opacity-90"
                      >
                        Play
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onQueue(item)}
                      className={`inline-flex min-h-touch-target items-center justify-center rounded-full bg-surface-container-high px-gutter-md font-label text-label-sm transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest ${added ? 'text-primary' : 'text-on-surface'}`}
                    >
                      {added ? 'Added' : '+ Queue'}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      </main>

      <footer className="pb-gutter-xs pt-gutter-xs">
        <ControlBar
          muted={room.muted}
          cameraOff={room.cameraOff}
          playing={room.playback.playing}
          searchActive
          unreadChat={room.unreadChat}
          lyricsDisabled={!room.playback.video}
          onToggleMute={room.toggleMute}
          onToggleCamera={room.toggleCamera}
          onPlayPause={() => {
            if (room.playback.playing) room.pausePlayback()
            else room.resumePlayback()
          }}
          onNext={() => room.setScreen('queue')}
          onSearch={() => room.setScreen('watch')}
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
