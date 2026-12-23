import { urlJoin } from '@opencloud-eu/web-client'
import { useClientService, useConfigStore, useUserStore } from '@opencloud-eu/web-pkg'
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
