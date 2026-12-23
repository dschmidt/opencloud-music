import type { useClientService } from '@opencloud-eu/web-pkg'

export type WebDav = ReturnType<typeof useClientService>['webdav']
export type Space = Parameters<WebDav['listFiles']>[0]

/** Creates a folder and those above it. It never fails, using the folder shows whether it is there. */
export async function createFolders(webdav: WebDav, space: Space, path: string) {
  const names = path.split('/').filter(Boolean)
  for (let depth = 1; depth <= names.length; depth++) {
    const folder = `/${names.slice(0, depth).join('/')}`
    // one that exists is refused
    await webdav
      .createFolder(space, { path: folder, fetchFolder: false })
      .catch((): undefined => undefined)
  }
}
