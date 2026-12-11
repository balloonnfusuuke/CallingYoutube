import type { ReactNode } from 'react'

export function PhoneShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh w-full bg-surface text-on-surface font-body antialiased">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-surface landscape:max-w-none">
        {children}
      </div>
    </div>
  )
}
