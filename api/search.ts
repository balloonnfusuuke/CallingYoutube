import type { VercelRequest, VercelResponse } from '@vercel/node'
import { handleSearchRequest } from '../server/searchHandler'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }
  const q = typeof req.query.q === 'string' ? req.query.q : ''
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all'
  const result = await handleSearchRequest({ q, filter })
  res.status(result.status).json(result.body)
}
