import { useClientService } from '@opencloud-eu/web-pkg'
import { urlJoin } from '@opencloud-eu/web-client'
import { unref } from 'vue'
import { isStandalone } from '../standalone/config'
import { createSessionHttp } from '../standalone/sessionHttp'
import { session } from '../standalone/session'
import { createLibrary, type Library } from './library'
import type { Http } from './subsonic'

let library: Library | undefined

function useEmbeddedHttp(): Http {
  const { httpAuthenticated } = useClientService()
  return {
    async get<T>(endpoint: string, config?: object) {
      const { data } = await httpAuthenticated.get(urlJoin('/api/music/rest', endpoint), config)
      return { data: data as T }
    }
  }
}

export function useLibrary() {
  if (!library) {
    library = createLibrary(
      isStandalone() ? createSessionHttp(() => unref(session)) : useEmbeddedHttp()
    )
  }
  return library
}
