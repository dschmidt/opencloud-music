import { markRaw } from 'vue'
import { useGettext } from 'vue3-gettext'
import {
  createFileRouteOptions,
  createLocationSpaces,
  FilePickerModal,
  useModals,
  useSpacesStore
} from '@opencloud-eu/web-pkg'
import type { Resource } from '@opencloud-eu/web-client'

export const pictureTypes = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/x-ms-bmp',
  'image/tiff'
]

/** Lets the user pick a picture in OpenCloud. The ID of a file is a cover art ID of our service. */
export function usePicturePicker() {
  const { $gettext } = useGettext()
  const { dispatchModal } = useModals()
  const spacesStore = useSpacesStore()

  return (onPick: (coverArt: string) => void) => {
    const { personalSpace } = spacesStore
    dispatchModal({
      elementClass: 'file-picker-modal',
      title: $gettext('Choose a cover'),
      customComponent: markRaw(FilePickerModal),
      hideActions: true,
      focusTrapInitial: false,
      customComponentAttrs: () => ({
        allowedFileTypes: pictureTypes,
        parentFolderLink: createLocationSpaces(
          'files-spaces-generic',
          createFileRouteOptions(personalSpace, { path: '', fileId: personalSpace.fileId })
        ),
        callbackFn: ({ resource }: { resource: Resource }) => {
          if (pictureTypes.includes(resource.mimeType ?? '')) {
            onPick(resource.fileId ?? resource.id)
          }
        }
      })
    })
  }
}
