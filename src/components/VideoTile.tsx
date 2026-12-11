import { useEffect, useRef } from 'react'
import { Icon } from './Icon'

type Props = {
  stream: MediaStream | null
  label: string
  size: 'self' | 'partner' | 'self-sm' | 'partner-lg'
  muted?: boolean
  mirror?: boolean
}

const sizeClass = {
  self: 'w-11 h-14 rounded-sm',
  partner: 'w-16 h-20 rounded-md',
  'self-sm': 'w-12 h-14 rounded-sm',
  'partner-lg': 'w-20 h-24 rounded-md',
}

export function VideoTile({
  stream,
  label,
  size,
  muted = false,
  mirror = false,
}: Props) {
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
  }, [stream])

  return (
    <div
      className={`${sizeClass[size]} overflow-hidden bg-surface-container-high border border-outline relative`}
    >
      {stream ? (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted={muted}
          className={`h-full w-full object-cover ${mirror ? 'scale-x-[-1]' : ''}`}
          aria-label={label}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <Icon name="person" className="text-headline-md text-on-surface-variant" />
        </div>
      )}
    </div>
  )
}
