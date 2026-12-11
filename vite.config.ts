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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (env.YOUTUBE_API_KEY) {
    process.env.YOUTUBE_API_KEY = env.YOUTUBE_API_KEY
  }

  return {
    plugins: [react(), tailwindcss(), searchApiPlugin()],
  }
})
