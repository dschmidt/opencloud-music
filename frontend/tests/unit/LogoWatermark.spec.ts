import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LogoWatermark from '../../src/components/playlist/LogoWatermark.vue'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'
import { createFakeEngine } from './fixtures/fakeEngine'
import { getAlbumTracks } from './fixtures/library'

connectEngine(createFakeEngine)

describe('LogoWatermark', () => {
  beforeEach(() => usePlayer().clear())

  it('moves its bars only while something plays', async () => {
    const wrapper = mount(LogoWatermark)
    expect(wrapper.classes()).not.toContain('is-playing')

    await usePlayer().append(await getAlbumTracks('al-overkill'))
    expect(wrapper.classes()).toContain('is-playing')

    await usePlayer().togglePlay()
    expect(wrapper.classes()).not.toContain('is-playing')
  })
})
