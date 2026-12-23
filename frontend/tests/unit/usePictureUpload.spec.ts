import { beforeEach, describe, expect, it, vi } from 'vitest'

const putFileContents = vi.fn()
const createFolder = vi.fn()
vi.mock('@opencloud-eu/web-pkg', () => ({
  useClientService: () => ({ webdav: { putFileContents, createFolder } }),
  useSpacesStore: () => ({ personalSpace: { id: 'personal' } })
}))

import { usePictureUpload } from '../../src/library/usePictureUpload'

const picture = () =>
  Object.assign(new File(['x'], 'My Logo.PNG'), { arrayBuffer: async () => new ArrayBuffer(1) })

describe('usePictureUpload', () => {
  beforeEach(() => {
    putFileContents.mockReset().mockResolvedValue({ id: 'id', fileId: 's!1' })
    createFolder.mockReset().mockRejectedValue(new Error('exists'))
  })

  it('uploads under a random name', async () => {
    expect(await usePictureUpload()(picture())).toBe('s!1')
    expect(putFileContents.mock.lastCall?.[1].path).toMatch(
      /^\/\.apps\/music\/radio\/covers\/[0-9a-f-]{36}\.png$/
    )
    expect(createFolder).not.toHaveBeenCalled()
  })

  it('creates the folders when they are missing', async () => {
    putFileContents.mockRejectedValueOnce({ statusCode: 409 })
    expect(await usePictureUpload()(picture())).toBe('s!1')
    expect(createFolder.mock.calls.map(([, { path }]) => path)).toEqual([
      '/.apps',
      '/.apps/music',
      '/.apps/music/radio',
      '/.apps/music/radio/covers'
    ])
  })

  it('fails for any other reason', async () => {
    putFileContents.mockRejectedValue({ statusCode: 507 })
    await expect(usePictureUpload()(picture())).rejects.toEqual({ statusCode: 507 })
    expect(putFileContents).toHaveBeenCalledTimes(1)
  })
})
