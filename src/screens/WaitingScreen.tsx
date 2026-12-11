import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { Logo } from '../components/Logo'
import { useRoom } from '../context/RoomContext'

export function WaitingScreen() {
  const { roomCode, leave } = useRoom()
  const navigate = useNavigate()
  const [copied, setCopied] = useState(false)
  const link = `${window.location.origin}/r/${roomCode}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      /* ignore */
    }
  }

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Watch Together',
          text: 'Join my quiet room',
          url: link,
        })
        return
      } catch {
        /* fall through */
      }
    }
    await copy()
  }

  return (
    <div className="flex min-h-dvh w-full flex-col justify-between px-page-margin py-gutter-xl">
      <div className="h-gutter-lg" aria-hidden="true" />
      <main className="my-auto flex flex-col items-center gap-gutter-lg text-center">
        <div className="flex flex-col items-center gap-gutter-md">
          <Logo />
          <h1 className="text-balance font-display text-display-lg-mobile text-on-surface">
            Waiting for your partner
          </h1>
          <p className="max-w-xs text-balance font-body text-body-lg text-on-surface-variant">
            Send them this link and they can join with one tap.
          </p>
        </div>

        <article className="flex w-full flex-col gap-gutter-md rounded-lg bg-surface-container p-gutter-md text-left">
          <div className="rounded-md border border-outline-variant bg-surface-container-low px-gutter-md py-gutter-sm">
            <p className="truncate font-mono text-mono-sm text-on-surface">
              {link.replace(/^https?:\/\//, '')}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-gutter-sm">
            <button
              type="button"
              onClick={() => void copy()}
              className="inline-flex min-h-touch-target items-center justify-center rounded-full bg-primary px-gutter-md font-label text-label-lg text-on-primary transition-opacity duration-state-change ease-state-change hover:opacity-90"
            >
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <button
              type="button"
              onClick={() => void share()}
              className="inline-flex min-h-touch-target items-center justify-center rounded-full bg-surface-container-high px-gutter-md font-label text-label-lg text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest"
            >
              Share
            </button>
          </div>
        </article>

        <div className="inline-flex items-center gap-gutter-sm text-on-surface-variant">
          <Icon name="headphones" className="text-title-md" />
          <span className="font-body text-body-md text-on-surface-variant">
            Earphones recommended
          </span>
        </div>
      </main>

      <footer className="flex items-center justify-center pb-gutter-sm">
        <button
          type="button"
          onClick={() => {
            leave()
            navigate('/')
          }}
          className="inline-flex min-h-touch-target items-center justify-center rounded-full px-gutter-lg font-label text-label-lg text-on-surface-variant transition-colors duration-state-change ease-state-change hover:text-on-surface"
        >
          Leave room
        </button>
      </footer>
    </div>
  )
}
