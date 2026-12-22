import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'

const get = vi.fn()
vi.mock('@opencloud-eu/web-pkg', () => ({
  useClientService: () => ({ httpAuthenticated: { get } })
}))

import { gettext } from './fixtures/gettext'
import ConnectPlayer from '../../src/views/ConnectPlayer.vue'

const mountConnectPlayer = (props = {}) =>
  mount(ConnectPlayer, { props, global: { stubs: { RouterLink: RouterLinkStub } } })

describe('ConnectPlayer', () => {
  it('renders the banner and placeholder copy', async () => {
    get.mockResolvedValueOnce({ data: { 'subsonic-response': { status: 'ok' } } })
    const wrapper = mountConnectPlayer()
    await flushPromises()
    expect(wrapper.find('[data-testid="music-title"] img').attributes('alt')).toBe(
      'OpenCloud Music'
    )
    expect(wrapper.text()).toContain('Subsonic-compatible endpoint')
  })

  it('links to the app tokens of the account', async () => {
    get.mockResolvedValueOnce({ data: { 'subsonic-response': { status: 'ok' } } })
    const wrapper = mountConnectPlayer()
    await flushPromises()
    const link = wrapper.findComponent(RouterLinkStub)
    expect(link.text()).toBe('app token')
    expect(link.props('to')).toEqual({
      name: 'account-extension',
      query: { 'extension-id': 'com.github.opencloud-eu.web.runtime.preferences-panels.app-tokens' }
    })
  })

  it('keeps the link within the sentence in another language', async () => {
    gettext.current = 'de'
    get.mockResolvedValueOnce({ data: { 'subsonic-response': { status: 'ok' } } })
    const wrapper = mountConnectPlayer()
    await flushPromises()
    const link = wrapper.findComponent(RouterLinkStub)
    expect(link.text()).toBe('App-Token')
    expect(link.element.previousElementSibling?.textContent).toMatch(/einem OpenCloud-$/)
    expect(link.element.nextElementSibling?.textContent).toMatch(/^ ein, um /)
  })

  it('shows the username from tokenInfo when the backend answers', async () => {
    get.mockResolvedValueOnce({
      data: { 'subsonic-response': { status: 'ok', tokenInfo: { username: 'admin' } } }
    })
    const wrapper = mountConnectPlayer()
    await flushPromises()
    expect(get).toHaveBeenCalledWith('/api/music/rest/tokenInfo?f=json')
    expect(wrapper.find('[data-testid="music-status"]').text()).toContain('admin')
  })

  it('surfaces errors when the backend call fails', async () => {
    get.mockRejectedValueOnce(new Error('proxy down'))
    const wrapper = mountConnectPlayer()
    await flushPromises()
    const status = wrapper.find('[data-testid="music-status"]')
    expect(status.text()).toContain('Backend unreachable')
    expect(status.text()).toContain('proxy down')
  })

  it('tells that the full app needs a newer OpenCloud where it stands in for it', async () => {
    get.mockResolvedValue({ data: { 'subsonic-response': { status: 'ok' } } })
    expect(mountConnectPlayer().find('[data-testid="music-placeholder"]').exists()).toBe(false)
    expect(
      mountConnectPlayer({ placeholder: true }).find('[data-testid="music-placeholder"]').text()
    ).toContain('OpenCloud 9.4 or newer')
    await flushPromises()
  })
})
