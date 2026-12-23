import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { reactive, ref, unref } from 'vue'

const FOLDER = 's$p!folder'
const FILE = 's$p!stations'
const missing = Object.assign(new Error('not found'), { statusCode: 404 })

const listFiles = vi.fn()
const createFolder = vi.fn()
let spaces: { personalSpace?: object }
let events: EventTarget
let supportSSE = true
vi.mock('@opencloud-eu/web-pkg', () => ({
  useCapabilityStore: () => ({ supportSSE }),
  useSpacesStore: () => spaces,
  useClientService: () => ({
    initiatorId: 'this-tab',
    sseAuthenticated: events,
    webdav: { listFiles, createFolder }
  })
}))

import { connectRadioUpdates } from '../../src/library/radioUpdates'

const hasStations = ref(false)
const isOpenCloudServer = vi.fn()
const onStations = vi.fn()
const onFile = vi.fn()

const send = (topic: string, data: object) =>
  events.dispatchEvent(new MessageEvent(topic, { data: JSON.stringify(data) }))

const connect = () =>
  connectRadioUpdates({
    hasStations: () => unref(hasStations),
    isOpenCloudServer,
    onStations,
    onFile
  })

async function start() {
  connect()
  hasStations.value = true
  await flushPromises()
}

describe('updates of the radio stations', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    events = new EventTarget()
    supportSSE = true
    hasStations.value = false
    spaces = reactive({ personalSpace: { id: 's$p' } })
    listFiles.mockResolvedValue({ resource: { id: FOLDER }, children: [{ id: FILE }] })
    createFolder.mockResolvedValue(undefined)
    isOpenCloudServer.mockResolvedValue(true)
  })

  it('tells when someone else changes or deletes the file', async () => {
    await start()
    send('postprocessing-finished', { itemid: FILE, parentitemid: FOLDER, initiatorid: '' })
    expect(onStations).toHaveBeenCalledTimes(1)
    send('item-trashed', { itemid: FILE, parentitemid: '', initiatorid: 'other-tab' })
    expect(onStations).toHaveBeenCalledTimes(2)
  })

  it('leaves out what this tab changed and what is elsewhere', async () => {
    await start()
    send('postprocessing-finished', { itemid: FILE, parentitemid: FOLDER, initiatorid: 'this-tab' })
    send('postprocessing-finished', { itemid: 's$p!song', parentitemid: 's$p!music' })
    expect(onStations).not.toHaveBeenCalled()
  })

  it('names every file that changed, also by this tab', async () => {
    await start()
    send('postprocessing-finished', { itemid: 's$p!cover', initiatorid: 'this-tab' })
    expect(onFile).toHaveBeenCalledWith('s$p!cover')
  })

  it('creates the folder when it is missing and notices the first file in it', async () => {
    listFiles.mockRejectedValueOnce(missing)
    listFiles.mockResolvedValueOnce({ resource: { id: FOLDER }, children: [] })
    createFolder.mockRejectedValueOnce(new Error('exists'))
    await start()
    expect(createFolder.mock.calls.map(([, { path }]) => path)).toEqual([
      '/.apps',
      '/.apps/music',
      '/.apps/music/radio'
    ])

    send('postprocessing-finished', { itemid: FILE, parentitemid: FOLDER })
    expect(onStations).toHaveBeenCalledTimes(1)
  })

  it('creates nothing when the folder cannot be read for another reason', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined)
    listFiles.mockRejectedValue(new Error('down'))
    await start()
    expect(createFolder).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalled()
  })

  it('waits for the personal space', async () => {
    spaces.personalSpace = undefined
    await start()
    expect(listFiles).not.toHaveBeenCalled()
    spaces.personalSpace = { id: 's$p' }
    await flushPromises()
    expect(listFiles).toHaveBeenCalledTimes(1)
  })

  it('does nothing before there are stations, and starts only once', async () => {
    connect()
    await flushPromises()
    send('postprocessing-finished', { itemid: FILE, parentitemid: FOLDER })
    expect(listFiles).not.toHaveBeenCalled()
    expect(onFile).not.toHaveBeenCalled()

    hasStations.value = true
    await flushPromises()
    spaces.personalSpace = { id: 's$p' }
    await flushPromises()
    send('postprocessing-finished', { itemid: FILE, parentitemid: FOLDER })
    expect(listFiles).toHaveBeenCalledTimes(1)
    expect(onStations).toHaveBeenCalledTimes(1)
  })

  it('does nothing without events', async () => {
    supportSSE = false
    await start()
    expect(listFiles).not.toHaveBeenCalled()
  })

  it('does nothing with the server of someone else', async () => {
    isOpenCloudServer.mockResolvedValue(false)
    await start()
    send('postprocessing-finished', { itemid: FILE, parentitemid: FOLDER })
    expect(listFiles).not.toHaveBeenCalled()
    expect(createFolder).not.toHaveBeenCalled()
    expect(onFile).not.toHaveBeenCalled()
  })

  it('keeps its errors to itself', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined)
    const listeners: ((event: MessageEvent) => void)[] = []
    vi.spyOn(events, 'addEventListener').mockImplementation((_, listener) => {
      listeners.push(listener as (event: MessageEvent) => void)
    })
    await start()
    onFile.mockImplementation(() => {
      throw new Error('broken')
    })
    for (const data of ['no json', 'null', JSON.stringify({ itemid: FILE })]) {
      expect(() => listeners[0](new MessageEvent('file-touched', { data }))).not.toThrow()
    }
    expect(log).toHaveBeenCalledTimes(3)
  })
})
