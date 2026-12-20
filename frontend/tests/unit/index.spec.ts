import { beforeEach, describe, expect, it, vi } from 'vitest'

const progressBar = vi.hoisted(() => ({ progressBarExtensionPoint: undefined as unknown }))
vi.mock('../../src/progressBar', () => progressBar)

const setup = async () => {
  const { default: app } = await import('../../src/index')
  const { default: ConnectPlayer } = await import('../../src/views/ConnectPlayer.vue')
  const { default: Music } = await import('../../src/views/Music.vue')
  return { ...app.setup({ applicationConfig: {} }), ConnectPlayer, Music }
}

describe('the app', () => {
  beforeEach(() => vi.resetModules())

  it('stands in with the connect page on an OpenCloud Web without the progress bar', async () => {
    progressBar.progressBarExtensionPoint = undefined
    const { routes, ConnectPlayer } = await setup()

    expect(routes).toEqual([
      expect.objectContaining({
        path: '/',
        alias: '/connect',
        component: ConnectPlayer,
        props: { placeholder: true }
      })
    ])
  })

  it('has the page of the new app and the connect page on an OpenCloud Web with the progress bar', async () => {
    progressBar.progressBarExtensionPoint = { id: 'app.runtime.progress-bar' }
    const { routes, ConnectPlayer, Music } = await setup()

    expect(routes).toEqual([
      expect.objectContaining({ path: '/', component: Music }),
      expect.objectContaining({ path: '/connect', component: ConnectPlayer })
    ])
  })
})
