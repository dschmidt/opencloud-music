import { useClientService, useSpacesStore } from '@opencloud-eu/web-pkg'

const FOLDERS = ['/.apps', '/.apps/music', '/.apps/music/radio', '/.apps/music/radio/covers']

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
    const path = `${FOLDERS.at(-1)}/${crypto.randomUUID()}.${extension}`
    const content = await picture.arrayBuffer()
    const put = () => webdav.putFileContents(personalSpace, { path, content })

    const { fileId, id } = await put().catch(async (reason) => {
      if (!hasNoFolder(reason)) {
        throw reason
      }
      for (const folder of FOLDERS) {
        // one that exists is refused, and without the folder the upload fails again
        await webdav
          .createFolder(personalSpace, { path: folder, fetchFolder: false })
          .catch((): undefined => undefined)
      }
      return put()
    })
    return fileId ?? id
  }
}
