import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, unref } from 'vue'
import { createFakeWindow } from './fixtures/playerWindow'

const load = () => import('../../src/player/playerWindow')

describe('playerWindow', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.head.innerHTML = ''
    document.documentElement.removeAttribute('data-theme')
  })

  it('cannot open a window in a browser that has none to offer', async () => {
    const { canOpenPlayerWindow, playerWindow, togglePlayerWindow } = await load()
    expect(canOpenPlayerWindow()).toBe(false)
    await togglePlayerWindow()
    expect(unref(playerWindow)).toBeUndefined()
  })

  it('opens a window that looks like the page', async () => {
    const opened = createFakeWindow()
    vi.stubGlobal('documentPictureInPicture', { requestWindow: async () => opened })
    document.documentElement.setAttribute('data-theme', 'dark')
    const style = document.createElement('style')
    style.textContent = '.music { color: red; }'
    document.head.append(style)

    const { canOpenPlayerWindow, playerWindow, togglePlayerWindow } = await load()
    expect(canOpenPlayerWindow()).toBe(true)
    await togglePlayerWindow()
    expect(unref(playerWindow)).toBe(opened)
    expect(opened.document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(opened.document.head.querySelector('style')?.textContent).toContain('.music')
  })

  it('follows a change of the theme while it is open, and stops once it is closed', async () => {
    const opened = createFakeWindow()
    vi.stubGlobal('documentPictureInPicture', { requestWindow: async () => opened })
    document.documentElement.setAttribute('data-theme', 'light')
    const { togglePlayerWindow } = await load()
    await togglePlayerWindow()
    const theme = () => opened.document.documentElement.getAttribute('data-theme')

    document.documentElement.setAttribute('data-theme', 'dark')
    await nextTick()
    expect(theme()).toBe('dark')
    document.documentElement.removeAttribute('data-theme')
    await nextTick()
    expect(theme()).toBeNull()

    await togglePlayerWindow()
    document.documentElement.setAttribute('data-theme', 'light')
    await nextTick()
    expect(theme()).toBeNull()
  })

  it('closes the open window and forgets it', async () => {
    const opened = createFakeWindow()
    vi.stubGlobal('documentPictureInPicture', { requestWindow: async () => opened })
    const { playerWindow, togglePlayerWindow } = await load()
    await togglePlayerWindow()

    await togglePlayerWindow()
    expect(opened.close).toHaveBeenCalled()
    expect(unref(playerWindow)).toBeUndefined()
  })
})
