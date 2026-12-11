import type { SearchFilter, SearchResponse } from './types'

const memoryCache = new Map<string, SearchResponse>()

export async function searchVideos(
  q: string,
  filter: SearchFilter = 'all',
): Promise<SearchResponse> {
  const key = `${filter}:${q.trim().toLowerCase()}`
  const cached = memoryCache.get(key)
  if (cached) return cached

  const params = new URLSearchParams({ q: q.trim(), filter })
  const res = await fetch(`/api/search?${params}`)
  const body = (await res.json()) as SearchResponse
  memoryCache.set(key, body)
  return body
}
