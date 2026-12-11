import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { HomePage } from './screens/HomePage'
import { RoomPage } from './screens/RoomPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/r/:roomCode" element={<RoomPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
