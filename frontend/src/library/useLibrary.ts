import { useClientService } from '@opencloud-eu/web-pkg'
import { createLibrary, type Library } from './library'

let library: Library | undefined

export function useLibrary() {
  if (!library) {
    const { httpAuthenticated } = useClientService()
    library = createLibrary({
      async get<T>(url: string, config?: object) {
        const { data } = await httpAuthenticated.get(url, config)
        return { data: data as T }
      }
    })
  }
  return library
}
