import type { NowPlayingProvider } from './nowPlayingProvider'
import { pollTrack } from './pollTrack'

/** no server puts more audio between two titles */
const MAX_INTERVAL = 256 * 1024

function decode(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('latin1').decode(bytes)
  }
}

/** Radio Paradise puts the cover here, others a website or any text: that is no picture then */
function getPictureUrl(text: string) {
  const address = /StreamUrl='(.*?)';/s.exec(text)?.[1].trim() ?? ''
  return /^https?:/i.test(address) && URL.canParse(address)
    ? address.replace(/^http:/i, 'https:')
    : undefined
}

/**
 * The titles within the audio: a server that gets asked for them puts one behind every
 * `icy-metaint` bytes. This reads a connection of its own up to the first one.
 */
export const icy: NowPlayingProvider = {
  matches: () => true,
  follow: pollTrack(async ({ url, request }, { signal }) => {
    const connection = new AbortController()
    const close = () => connection.abort()
    signal.addEventListener('abort', close)
    try {
      const response = await request(url, {
        headers: { 'Icy-MetaData': '1' },
        signal: connection.signal
      })
      const interval = Number(response.headers.get('icy-metaint'))
      if (!response.ok || !response.body || !interval || interval > MAX_INTERVAL) {
        throw new Error(`${url} has no titles`)
      }
      const reader = response.body.getReader()
      let bytes = new Uint8Array()
      let end = interval + 1
      while (bytes.length < end) {
        const { value, done } = await reader.read()
        if (done) {
          throw new Error(`${url} ended before its first title`)
        }
        const joined = new Uint8Array(bytes.length + value.length)
        joined.set(bytes)
        joined.set(value, bytes.length)
        bytes = joined
        if (bytes.length > interval) {
          end = interval + 1 + bytes[interval] * 16
        }
      }
      const text = decode(bytes.subarray(interval + 1, end))
      const title = /StreamTitle='(.*?)';/s.exec(text)?.[1].trim()
      // stations without a song tell their own name
      return title && title !== response.headers.get('icy-name')
        ? { title, pictureUrl: getPictureUrl(text) }
        : undefined
    } finally {
      signal.removeEventListener('abort', close)
      close()
    }
  })
}
