import { describe, expect, it } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import Music from '../../src/views/Music.vue'

describe('Music', () => {
  it('links to the connect page', () => {
    const wrapper = mount(Music, { global: { stubs: { RouterLink: RouterLinkStub } } })

    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'music-connect' })
  })
})
