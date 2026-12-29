import { urlJoin } from '@opencloud-eu/web-client'
import { useClientService, useConfigStore, useUserStore } from '@opencloud-eu/web-pkg'
import type { CastMedia } from '@opencloud-eu/cast-pkg'
import type { Track } from '../library/types'

/**
 * Makes the URL of a track for an audio element: that sends no token, so the URL of a song is
 * signed. A page on https only plays a station over https.
 */
export function useStreamUrl() {
  const clientService = useClientService()
  const configStore = useConfigStore()
  const userStore = useUserStore()

  return ({ id, station }: Track) =>
    station
      ? Promise.resolve(station.streamUrl.replace(/^http:/i, 'https:'))
      : clientService.ocs.signUrl(
          urlJoin(configStore.serverUrl, 'dav/spaces', encodeURIComponent(id)),
          userStore.user.onPremisesSamAccountName
        )
}

/**
 * Describes a track for a cast device: it fetches the song by itself and sends no token, so the
 * address is a signed one. A station is none of OpenCloud, so the device gets its own address.
 */
export function useCastMedia() {
  const getUrl = useStreamUrl()

  return async (track: Track): Promise<CastMedia> => ({
    url: await getUrl(track),
    mimeType: track.contentType ?? 'audio/mpeg',
    title: track.title,
    caption: [track.artist, track.album].filter(Boolean).join(' - '),
    duration: track.duration || undefined
  })
}
