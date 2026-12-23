import { watch } from 'vue'
import { useCapabilityStore, useClientService, useSpacesStore } from '@opencloud-eu/web-pkg'
import { z } from 'zod'
import { createFolders, type Space, type WebDav } from './createFolders'

const FOLDER = '/.apps/music/radio'

const TOPICS = [
  'postprocessing-finished',
  'file-touched',
  'item-renamed',
  'item-moved',
  'item-trashed',
  'item-restored'
]

const FileEventSchema = z.object({
  itemid: z.string().optional(),
  parentitemid: z.string().optional(),
  initiatorid: z.string().optional()
})

const isMissing = (reason: unknown) => (reason as { statusCode?: number })?.statusCode === 404

/** the folder with the stations, which has to exist to be recognized in the events */
async function openFolder(webdav: WebDav, space: Space) {
  try {
    return await webdav.listFiles(space, { path: FOLDER })
  } catch (reason) {
    if (!isMissing(reason)) {
      throw reason
    }
  }
  await createFolders(webdav, space, FOLDER)
  return webdav.listFiles(space, { path: FOLDER })
}

/**
 * Follows the events of OpenCloud about files once there are stations: `onStations` when someone
 * else changed them, `onFile` with the ID of any file that changed.
 */
export function connectRadioUpdates({
  hasStations,
  isOpenCloudServer,
  onStations,
  onFile
}: {
  hasStations: () => boolean
  /** another server keeps its stations elsewhere */
  isOpenCloudServer: () => Promise<boolean>
  onStations: () => unknown
  onFile: (id: string) => unknown
}) {
  const clientService = useClientService()
  const capabilityStore = useCapabilityStore()
  const spacesStore = useSpacesStore()
  let folderId: string | undefined
  const radioFiles = new Set<string>()

  // an event names files by ID only, and a deleted one comes without its folder
  function handle({ itemid, parentitemid, initiatorid }: z.infer<typeof FileEventSchema>) {
    if (!itemid) {
      return
    }
    onFile(itemid)
    if (folderId && parentitemid === folderId) {
      radioFiles.add(itemid)
    }
    if (radioFiles.has(itemid) && initiatorid !== clientService.initiatorId) {
      onStations()
    }
  }

  // an error in here would keep the event from the listeners of OpenCloud Web that come after it
  function onEvent({ data }: MessageEvent<string>) {
    try {
      handle(FileEventSchema.parse(JSON.parse(data)))
    } catch (reason) {
      console.error('the radio stations cannot follow an event', reason)
    }
  }

  // the user is signed in once there is a personal space, the events need that
  watch(
    () => (hasStations() ? spacesStore.personalSpace : undefined),
    async (space) => {
      if (!space || !capabilityStore.supportSSE) {
        return
      }
      try {
        if (!(await isOpenCloudServer())) {
          return
        }
        for (const topic of TOPICS) {
          clientService.sseAuthenticated.addEventListener(topic, onEvent)
        }
        const { resource, children } = await openFolder(clientService.webdav, space)
        folderId = resource.id
        children.forEach(({ id }) => radioFiles.add(id))
      } catch (reason) {
        console.error('the radio stations will not update by themselves', reason)
      }
    },
    { once: true }
  )
}
