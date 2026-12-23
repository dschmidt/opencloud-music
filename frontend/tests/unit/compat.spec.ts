import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'

const web = vi.hoisted(() => ({ progressBarExtensionPoint: undefined as unknown }))
const CustomComponentTarget = defineComponent({
  props: { extensionPoint: Object, componentProps: Object },
  render: () => h('div')
})
vi.mock('@opencloud-eu/web-pkg', () => ({
  get progressBarExtensionPoint() {
    return web.progressBarExtensionPoint
  },
  get CustomComponentTarget() {
    return CustomComponentTarget
  },
  createVirtualCursorElement: ({ clientX, clientY }: MouseEvent) => ({ clientX, clientY })
}))
vi.mock('../../src/compat/tree/OcTree.vue', () => ({
  __esModule: true,
  default: { props: ['data'], template: '<div data-testid="own-tree">{{ data }}</div>' }
}))

import { findNavScroller, OcTree, ProgressBar, showAtPointer } from '../../src/compat'

const mountTree = async (components = {}) => {
  const wrapper = mount(OcTree, { attrs: { data: ['node'] }, global: { components } })
  await flushPromises()
  return wrapper
}

describe('compat', () => {
  describe('OcTree', () => {
    const webTree = { template: '<div data-testid="web-tree">{{ data }}</div>' }

    it('is the one of a Web that selects several nodes', async () => {
      const props = { data: Array, multiple: Boolean }
      const wrapper = await mountTree({ OcTree: { ...webTree, props } })
      expect(wrapper.find('[data-testid="web-tree"]').text()).toContain('node')
    })

    it.each([{}, { OcTree: { ...webTree, props: { data: Array } } }])(
      'is our own without that',
      async (components) => {
        const wrapper = await mountTree(components)
        expect(wrapper.find('[data-testid="own-tree"]').text()).toContain('node')
      }
    )
  })

  describe('ProgressBar', () => {
    const OcProgress = defineComponent({ props: ['value', 'max'], render: () => h('div') })
    const mountBar = (active = true) =>
      mount(ProgressBar, {
        props: { progress: 40, active, updateInterval: 250 },
        global: { components: { OcProgress } }
      })

    it('is the one the user picked', () => {
      web.progressBarExtensionPoint = { id: 'progress-bar' }
      const target = mountBar().findComponent(CustomComponentTarget)
      expect(target.props()).toEqual({
        extensionPoint: { id: 'progress-bar' },
        componentProps: { progress: 40, active: true, updateInterval: 250 }
      })
    })

    it('is a plain one on a Web without the extension point', () => {
      web.progressBarExtensionPoint = undefined
      expect(mountBar().findComponent(OcProgress).props()).toEqual({ value: 40, max: 100 })
      expect(mountBar(false).findComponent(OcProgress).exists()).toBe(false)
    })
  })

  describe('showAtPointer', () => {
    const show = vi.fn()
    const menu = { $props: { dropId: 'menu' }, show } as any
    const showAt = (clientX: number) => {
      showAtPointer(menu, new MouseEvent('contextmenu', { clientX }))
      vi.runAllTimers()
    }
    const getShown = () => show.mock.calls.map(([{ anchorElement }]) => anchorElement.clientX)

    beforeEach(() => {
      vi.useFakeTimers()
      show.mockClear()
    })
    afterEach(() => {
      document.body.innerHTML = ''
      vi.useRealTimers()
    })

    it('shows a closed menu once', () => {
      showAt(1)
      expect(getShown()).toEqual([1])
    })

    it('shows an open menu again after a Web that closes it had the time to', () => {
      document.body.innerHTML = '<div id="menu" />'
      showAt(2)
      expect(getShown()).toEqual([2, 2])
    })
  })

  it.each([
    ['<div class="oc-sidebar-nav-scroll-area"><i /></div>', 'oc-sidebar-nav-scroll-area'],
    ['<i />', 'nav']
  ])('finds what scrolls the navigation', (content, expected) => {
    document.body.innerHTML = `<aside id="web-nav-sidebar" class="nav">${content}</aside>`
    expect(findNavScroller(document.querySelector('i')!)?.className).toBe(expected)
  })
})
