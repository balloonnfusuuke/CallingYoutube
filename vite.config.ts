import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { handleSearchRequest } from './server/searchHandler'

function searchApiPlugin(): Plugin {
  return {
    name: 'watch-together-search-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.startsWith('/api/turn')) {
          const iceServers: Array<{
            urls: string | string[]
            username?: string
            credential?: string
          }> = [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
          ]
          const user = process.env.METERED_TURN_USERNAME
          const cred = process.env.METERED_TURN_CREDENTIAL
          const turnHost = process.env.METERED_TURN_HOST || 'openrelay.metered.ca'
          if (user && cred) {
            iceServers.push(
              { urls: `turn:${turnHost}:80`, username: user, credential: cred },
              {
                urls: `turn:${turnHost}:80?transport=tcp`,
                username: user,
                credential: cred,
              },
              { urls: `turn:${turnHost}:443`, username: user, credential: cred },
              {
                urls: `turns:${turnHost}:443?transport=tcp`,
                username: user,
                credential: cred,
              },
            )
          }
          res.setHeader('Content-Type', 'application/json')
          res.statusCode = 200
          res.end(JSON.stringify({ iceServers, turn: Boolean(user && cred) }))
          return
        }
        if (!req.url?.startsWith('/api/search')) {
          next()
          return
        }
        try {
          const url = new URL(req.url, 'http://localhost')
          const result = await handleSearchRequest({
            q: url.searchParams.get('q') ?? '',
            filter: url.searchParams.get('filter') ?? 'all',
          })
          res.setHeader('Content-Type', 'application/json')
          res.statusCode = result.status
          res.end(JSON.stringify(result.body))
        } catch (err) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: String(err), results: [], fallback: true }))
        }
      })
    },
  }
}

function translateApiPlugin(): Plugin {
  return {
    name: 'watch-together-translate-api',
    configureServer(server) {
      server.middlewares.use('/api/translate', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Method not allowed' }))
          return
        }

        const chunks: Buffer[] = []
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        }
        let body: { lines?: unknown }
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
            lines?: unknown
          }
        } catch {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'invalid json' }))
          return
        }

        const lines = body.lines
        if (!Array.isArray(lines) || lines.some((l) => typeof l !== 'string')) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'lines must be a string array' }))
          return
        }
        if (lines.length > 200) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'max 200 lines' }))
          return
        }
        const total = lines.reduce((n, l) => n + l.length, 0)
        if (total > 8000) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'max 8000 characters total' }))
          return
        }

        const url = process.env.PLAMO_TRANSLATE_URL
        const key = process.env.PLAMO_TRANSLATE_KEY
        res.setHeader('Content-Type', 'application/json')
        if (!url || !key) {
          res.statusCode = 200
          res.end(JSON.stringify({ lines: null, error: 'not_configured' }))
          return
        }

        try {
          const upstream = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Translate-Key': key,
            },
            body: JSON.stringify({ lines }),
            signal: AbortSignal.timeout(120_000),
          })
          const text = await upstream.text()
          res.statusCode = 200
          res.end(text)
        } catch {
          res.statusCode = 200
          res.end(JSON.stringify({ lines: null, error: 'upstream_unreachable' }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (env.YOUTUBE_API_KEY) {
    process.env.YOUTUBE_API_KEY = env.YOUTUBE_API_KEY
  }
  if (env.PLAMO_TRANSLATE_URL) {
    process.env.PLAMO_TRANSLATE_URL = env.PLAMO_TRANSLATE_URL
  }
  if (env.PLAMO_TRANSLATE_KEY) {
    process.env.PLAMO_TRANSLATE_KEY = env.PLAMO_TRANSLATE_KEY
  }

  return {
    plugins: [react(), tailwindcss(), searchApiPlugin(), translateApiPlugin()],
  }
})
