import { useNavigate } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { PhoneShell } from '../components/PhoneShell'
import { createRoomCode } from '../lib/roomCode'

export function HomePage() {
  const navigate = useNavigate()

  return (
    <PhoneShell>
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
              onClick={() => navigate(`/r/${createRoomCode()}`)}
              className="inline-flex min-h-touch-target w-full items-center justify-center rounded-full bg-primary px-gutter-lg py-gutter-md font-label text-label-lg text-on-primary transition-opacity duration-state-change ease-state-change hover:opacity-90"
            >
              Create a room
            </button>
          </div>
        </main>
        <footer className="pb-gutter-sm text-center font-body text-body-md text-on-surface-variant">
          Private room for two. No account needed.
        </footer>
      </div>
    </PhoneShell>
  )
}
