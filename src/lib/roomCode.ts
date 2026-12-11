const ADJECTIVES = [
  'quiet',
  'amber',
  'midnight',
  'soft',
  'warm',
  'calm',
  'gentle',
  'cozy',
]
const NOUNS = ['room', 'lamp', 'cabin', 'train', 'pine', 'vinyl', 'night', 'rain']

export function createRoomCode(): string {
  const a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]
  const n = NOUNS[Math.floor(Math.random() * NOUNS.length)]
  const num = Math.floor(Math.random() * 90) + 10
  return `${a}-${n}-${num}`
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 48)
}

export function hostPeerId(roomCode: string): string {
  return `wt-${sanitizeRoomCode(roomCode)}-h`
}

export function guestPeerId(roomCode: string): string {
  return `wt-${sanitizeRoomCode(roomCode)}-g`
}
