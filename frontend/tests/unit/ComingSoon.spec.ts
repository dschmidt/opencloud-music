import { describe, expect, it } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import ComingSoon from '../../src/views/ComingSoon.vue'

describe('ComingSoon', () => {
  it('links to the connect page', () => {
    const wrapper = mount(ComingSoon, { global: { stubs: { RouterLink: RouterLinkStub } } })

    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'music-connect' })
  })
})
