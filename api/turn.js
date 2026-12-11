/**
 * Returns ICE servers for WebRTC.
 * - Always includes public STUN.
 * - If METERED_TURN_USERNAME + METERED_TURN_CREDENTIAL are set in Vercel env,
 *   also includes Metered Open Relay TURN URLs.
 * Credentials are never embedded in the client bundle.
 */
export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]

  const user = process.env.METERED_TURN_USERNAME
  const cred = process.env.METERED_TURN_CREDENTIAL
  const turnHost = process.env.METERED_TURN_HOST || 'openrelay.metered.ca'

  if (user && cred) {
    iceServers.push(
      {
        urls: `turn:${turnHost}:80`,
        username: user,
        credential: cred,
      },
      {
        urls: `turn:${turnHost}:80?transport=tcp`,
        username: user,
        credential: cred,
      },
      {
        urls: `turn:${turnHost}:443`,
        username: user,
        credential: cred,
      },
      {
        urls: `turns:${turnHost}:443?transport=tcp`,
        username: user,
        credential: cred,
      },
    )
  }

  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json({ iceServers, turn: Boolean(user && cred) })
}
