import type { SearchFilter, VideoItem } from './search/types'

/** Session draft for Select so remounting after Watch keeps query/results. */
export type SelectDraft = {
  query: string
  filter: SearchFilter
  results: VideoItem[]
  searched: boolean
  notice: string | null
  addedIds: string[]
}

let draft: SelectDraft = {
  query: '',
  filter: 'all',
  results: [],
  searched: false,
  notice: null,
  addedIds: [],
}

export function loadSelectDraft(): SelectDraft {
  return {
    ...draft,
    results: [...draft.results],
    addedIds: [...draft.addedIds],
  }
}

export function saveSelectDraft(next: SelectDraft) {
  draft = {
    ...next,
    results: [...next.results],
    addedIds: [...next.addedIds],
  }
}

export function clearSelectDraft() {
  draft = {
    query: '',
    filter: 'all',
    results: [],
    searched: false,
    notice: null,
    addedIds: [],
  }
}
