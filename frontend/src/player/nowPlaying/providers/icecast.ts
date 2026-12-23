import { getJson } from './getJson'
import type { NowPlayingProvider } from './nowPlayingProvider'
import { pollTrack } from './pollTrack'
import { toText } from './toText'

interface Mount {
  listenurl?: string
  title?: string
  artist?: string
}

const getPath = (url = '') => (URL.canParse(url) ? new URL(url).pathname : undefined)

/** Icecast lists its streams on a status page. The stream does not tell that it is one. */
export const icecast: NowPlayingProvider = {
  matches: () => true,
  follow: pollTrack(async ({ url, request }, { signal }) => {
    const { origin, pathname } = new URL(url)
    const answer = await getJson(request, `${origin}/status-json.xsl`, { signal })
    const mounts: Mount[] = [answer?.icestats?.source ?? []].flat()
    const mount = mounts.find(({ listenurl }) => getPath(listenurl) === pathname)
    if (!mount) {
      throw new Error(`${origin} does not list ${pathname}`)
    }
    const title = toText(mount.title)
    return title ? { title, artist: toText(mount.artist) } : undefined
  })
}
