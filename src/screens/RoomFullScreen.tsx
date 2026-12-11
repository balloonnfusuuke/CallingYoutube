import { useNavigate } from 'react-router-dom'
import { Logo } from '../components/Logo'

export function RoomFullScreen() {
  const navigate = useNavigate()
  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center gap-gutter-lg px-page-margin text-center">
      <Logo />
      <h1 className="font-display text-display-lg-mobile text-on-surface">
        This room is full
      </h1>
      <p className="max-w-xs font-body text-body-lg text-on-surface-variant">
        Watch Together is for two people. Create a new room instead.
      </p>
      <button
        type="button"
        onClick={() => navigate('/')}
        className="inline-flex min-h-touch-target items-center justify-center rounded-full bg-primary px-gutter-lg font-label text-label-lg text-on-primary"
      >
        Create a room
      </button>
    </div>
  )
}
