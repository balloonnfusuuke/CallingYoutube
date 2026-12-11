import { Icon } from '../components/Icon'
import { Logo } from '../components/Logo'
import { useRoom } from '../context/RoomContext'

export function RoomEntryScreen() {
  const { join, phase, error, partnerHere } = useRoom()
  const joining = phase === 'joining'

  return (
    <div className="flex min-h-dvh w-full flex-col justify-between px-page-margin pb-gutter-xl pt-gutter-xl">
      <main className="flex flex-col items-center gap-gutter-lg pt-gutter-lg text-center">
        <div className="flex flex-col items-center gap-gutter-md">
          <Logo />
          <h1 className="font-display text-display-lg-mobile text-on-surface">
            Watch Together
          </h1>
        </div>
        <p className="max-w-xs text-balance font-body text-body-lg text-on-surface-variant">
          Watch and listen together, wherever you are.
        </p>
        <div className="flex w-full flex-col items-center gap-gutter-md pt-gutter-sm">
          <button
            type="button"
            disabled={joining}
            onClick={() => void join()}
            className="inline-flex min-h-touch-target w-full items-center justify-center rounded-full bg-primary px-gutter-lg py-gutter-md font-label text-label-lg text-on-primary transition-opacity duration-state-change ease-state-change hover:opacity-90 disabled:opacity-60"
          >
            {joining ? 'Joining…' : 'Join the room'}
          </button>
          <div className="inline-flex items-center gap-gutter-sm text-on-surface-variant">
            <Icon name="headphones" className="text-title-md" />
            <span className="font-body text-body-md text-on-surface-variant">
              Earphones recommended
            </span>
          </div>
          {error && (
            <p className="font-body text-body-md text-error">{error}</p>
          )}
        </div>
      </main>
      <footer className="flex items-center justify-center gap-gutter-sm pb-gutter-sm">
        {partnerHere ? (
          <>
            <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
              <circle cx="4" cy="4" r="4" fill="#52C47B" />
            </svg>
            <span className="font-body text-body-md text-on-surface-variant">
              Your partner is already here
            </span>
          </>
        ) : (
          <span className="font-body text-body-md text-on-surface-variant">
            Your partner can join with this link
          </span>
        )}
      </footer>
    </div>
  )
}
