import { useParams } from 'react-router-dom'
import { PhoneShell } from '../components/PhoneShell'
import { RoomProvider, useRoom } from '../context/RoomContext'
import { sanitizeRoomCode } from '../lib/roomCode'
import { ChatScreen } from './ChatScreen'
import { QueueScreen } from './QueueScreen'
import { RoomEntryScreen } from './RoomEntryScreen'
import { RoomFullScreen } from './RoomFullScreen'
import { SelectScreen } from './SelectScreen'
import { WaitingScreen } from './WaitingScreen'
import { WatchScreen } from './WatchScreen'

function RoomRouter() {
  const { screen, phase } = useRoom()

  if (phase === 'full') return <RoomFullScreen />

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
    case 'watch':
    default:
      return <WatchScreen />
  }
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
