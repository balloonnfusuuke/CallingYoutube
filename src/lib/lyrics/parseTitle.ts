/**
 * Clean noisy YouTube titles into track / artist candidates for LRCLIB.
 */
export type TitleGuess = {
  trackName: string
  artistName: string
  query: string
}

const JUNK_PAREN =
  /\s*[\(\[【｛{][^\)\]】｝}]*?(official|mv|music\s*video|lyric|lyrics|audio|video|hd|4k|字幕|歌詞|フル|フルver|フルバージョン|live|remix|cover|karaoke|instrumental|teaser|trailer|short)[^\)\]】｝}]*[\)\]】｝}]/gi

const JUNK_SUFFIX =
  /\s*[-–—|｜/／]\s*(official\s*)?(music\s*)?video.*$/i

const FEAT =
  /\s*[\(\[]?\s*(feat\.?|ft\.?|featuring)\s+[^\)\]]+[\)\]]?/gi

function tidy(s: string) {
  return s
    .replace(/\s+/g, ' ')
    .replace(/^[-–—|｜/／\s]+|[-–—|｜/／\s]+$/g, '')
    .trim()
}

export function parseVideoTitle(
  title: string,
  channelTitle: string,
): TitleGuess {
  let raw = title
  // 「曲名」 / 『曲名』 wrappers often used in JP uploads
  const quoted = raw.match(/[「『]([^」』]+)[」』]/)
  if (quoted?.[1]) {
    raw = quoted[1]
    const before = tidy(title.slice(0, title.indexOf(quoted[0])))
    const artist = tidy(before) || tidy(channelTitle)
    raw = raw.replace(JUNK_PAREN, ' ')
    raw = raw.replace(FEAT, ' ')
    return {
      trackName: tidy(raw),
      artistName: artist || 'Unknown',
      query: `${tidy(raw)} ${artist}`,
    }
  }
  raw = raw.replace(JUNK_PAREN, ' ')
  raw = raw.replace(JUNK_SUFFIX, '')
  raw = raw.replace(FEAT, ' ')
  raw = tidy(raw)

  const separators = [' - ', ' – ', ' — ', ' | ', '｜', ' / ', '／', ' ― ']
  for (const sep of separators) {
    const idx = raw.indexOf(sep)
    if (idx <= 0) continue
    const left = tidy(raw.slice(0, idx))
    const right = tidy(raw.slice(idx + sep.length))
    if (!left || !right) continue

    // "Artist - Track" vs "Track / Artist" — prefer shorter side as artist when channel matches
    const channel = tidy(channelTitle)
    const leftLooksArtist =
      channel &&
      (channel.toLowerCase().includes(left.toLowerCase()) ||
        left.toLowerCase().includes(channel.toLowerCase().slice(0, 12)))
    if (leftLooksArtist) {
      return {
        trackName: right,
        artistName: left,
        query: `${left} ${right}`,
      }
    }
    // Default for "Title / Artist" and "Artist - Title": if sep is slash, left=track
    if (sep.includes('/') || sep.includes('／')) {
      return {
        trackName: left,
        artistName: right || channel,
        query: `${left} ${right || channel}`,
      }
    }
    return {
      trackName: right,
      artistName: left,
      query: `${left} ${right}`,
    }
  }

  const artist = tidy(channelTitle) || 'Unknown'
  return {
    trackName: raw || title,
    artistName: artist,
    query: `${raw || title} ${artist}`,
  }
}

export function looksJapanese(text: string): boolean {
  return /[\u3040-\u30ff\u3400-\u9fff]/.test(text)
}
