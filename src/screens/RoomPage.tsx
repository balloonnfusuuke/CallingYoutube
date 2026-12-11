import { useParams } from 'react-router-dom'
import { PhoneShell } from '../components/PhoneShell'
import { PlayerHost } from '../context/PlayerContext'
import { RoomProvider, useRoom } from '../context/RoomContext'
import { sanitizeRoomCode } from '../lib/roomCode'
import { ChatScreen } from './ChatScreen'
import { LyricsScreen } from './LyricsScreen'
import { QueueScreen } from './QueueScreen'
import { RoomEntryScreen } from './RoomEntryScreen'
import { RoomFullScreen } from './RoomFullScreen'
import { SelectScreen } from './SelectScreen'
import { WaitingScreen } from './WaitingScreen'
import { WatchScreen } from './WatchScreen'

function RoomRouter() {
  const { screen, phase, joined } = useRoom()

  if (phase === 'full') return <RoomFullScreen />

  const screens = (() => {
    switch (screen) {
      case 'entry':
        return <RoomEntryScreen />
      case 'waiting':
        return <WaitingScreen />
      case 'select':
        return <SelectScreen />
      case 'queue':
        return <QueueScreen />
      case 'chat':
        return <ChatScreen />
      case 'lyrics':
        return <LyricsScreen />
      case 'watch':
      default:
        return <WatchScreen />
    }
  })()

  // Warm + keep one YouTube player for the whole room visit after Join.
  if (joined) {
    return <PlayerHost>{screens}</PlayerHost>
  }
  return screens
}

export function RoomPage() {
  const params = useParams()
  const roomCode = sanitizeRoomCode(params.roomCode ?? '')

  if (!roomCode) {
    return (
      <PhoneShell>
        <div className="flex min-h-dvh items-center justify-center px-page-margin text-center">
          <p className="font-body text-body-lg text-on-surface-variant">Invalid room link</p>
        </div>
      </PhoneShell>
    )
  }

  return (
    <RoomProvider roomCode={roomCode}>
      <PhoneShell>
        <RoomRouter />
      </PhoneShell>
    </RoomProvider>
  )
}
