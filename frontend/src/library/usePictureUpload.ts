import { useClientService, useSpacesStore } from '@opencloud-eu/web-pkg'
import { createFolders } from './createFolders'

const FOLDER = '/.apps/music/radio/covers'

const hasNoFolder = (reason: unknown) =>
  [404, 409].includes((reason as { statusCode?: number })?.statusCode ?? 0)

/** Uploads a picture under a random name and returns its file ID, which is a cover art ID. */
export function usePictureUpload() {
  const clientService = useClientService()
  const spacesStore = useSpacesStore()

  return async (picture: File) => {
    const { webdav } = clientService
    const { personalSpace } = spacesStore
    const extension = picture.name.split('.').at(-1)?.toLowerCase()
    const path = `${FOLDER}/${crypto.randomUUID()}.${extension}`
    const content = await picture.arrayBuffer()
    const put = () => webdav.putFileContents(personalSpace, { path, content })

    const { fileId, id } = await put().catch(async (reason) => {
      if (!hasNoFolder(reason)) {
        throw reason
      }
      await createFolders(webdav, personalSpace, FOLDER)
      return put()
    })
    return fileId ?? id
  }
}
