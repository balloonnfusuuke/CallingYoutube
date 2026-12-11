import { Icon } from './Icon'

type Props = {
  muted: boolean
  cameraOff: boolean
  playing: boolean
  unreadChat?: number
  searchActive?: boolean
  onToggleMute: () => void
  onToggleCamera: () => void
  onPlayPause: () => void
  onNext: () => void
  onSearch: () => void
  onChat?: () => void
}

export function ControlBar({
  muted,
  cameraOff,
  playing,
  unreadChat = 0,
  searchActive = false,
  onToggleMute,
  onToggleCamera,
  onPlayPause,
  onNext,
  onSearch,
  onChat,
}: Props) {
  return (
    <section
      aria-label="Call and playback controls"
      className={`flex items-center justify-center ${onChat ? 'gap-gutter-sm' : 'gap-gutter-md'}`}
    >
      <button
        type="button"
        aria-label="Toggle microphone"
        onClick={onToggleMute}
        className={`inline-flex h-12 w-12 min-h-touch-target min-w-touch-target items-center justify-center rounded-full bg-surface-container-high transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest ${muted ? 'text-error' : 'text-on-surface'}`}
      >
        <Icon name={muted ? 'mic_off' : 'mic'} className="text-headline-md" />
      </button>

      <button
        type="button"
        aria-label="Toggle camera"
        onClick={onToggleCamera}
        className={`inline-flex h-12 w-12 min-h-touch-target min-w-touch-target items-center justify-center rounded-full bg-surface-container-high transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest ${cameraOff ? 'text-error' : 'text-on-surface'}`}
      >
        <Icon name={cameraOff ? 'videocam_off' : 'videocam'} className="text-headline-md" />
      </button>

      <button
        type="button"
        aria-label={playing ? 'Pause video' : 'Play video'}
        onClick={onPlayPause}
        className="inline-flex h-16 w-16 min-h-touch-target min-w-touch-target items-center justify-center rounded-full bg-primary text-on-primary transition-opacity duration-state-change ease-state-change hover:opacity-90"
      >
        <Icon
          name={playing ? 'pause' : 'play_arrow'}
          className="text-display-lg-mobile"
          filled
        />
      </button>

      <button
        type="button"
        aria-label="Next in queue"
        onClick={onNext}
        className="inline-flex h-12 w-12 min-h-touch-target min-w-touch-target items-center justify-center rounded-full bg-surface-container-high text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest"
      >
        <Icon name="skip_next" className="text-headline-md" />
      </button>

      {onChat && (
        <button
          type="button"
          aria-label="Open chat"
          onClick={onChat}
          className="relative inline-flex h-12 w-12 min-h-touch-target min-w-touch-target items-center justify-center rounded-full bg-surface-container-high text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest"
        >
          <Icon name="chat_bubble" className="text-headline-md" />
          {unreadChat > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-label text-[10px] font-bold text-on-primary">
              {unreadChat > 9 ? '9+' : unreadChat}
            </span>
          )}
        </button>
      )}

      <button
        type="button"
        aria-label="Search or add a song"
        aria-current={searchActive ? 'page' : undefined}
        onClick={onSearch}
        className={
          searchActive
            ? 'inline-flex h-12 w-12 min-h-touch-target min-w-touch-target items-center justify-center rounded-full border border-primary bg-primary-container text-primary'
            : 'inline-flex h-12 w-12 min-h-touch-target min-w-touch-target items-center justify-center rounded-full bg-surface-container-high text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest'
        }
      >
        <Icon name="search" className="text-headline-md" />
      </button>
    </section>
  )
}
