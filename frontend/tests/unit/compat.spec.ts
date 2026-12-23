import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'

const WebTarget = defineComponent({
  props: { extensionPoint: Object, componentProps: Object },
  render: () => h('div')
})
vi.mock('@opencloud-eu/web-pkg', () => ({
  get CustomComponentTarget() {
    return WebTarget
  }
}))
const reloadChildren = vi.hoisted(() => vi.fn())
vi.mock('../../src/compat/tree/OcTree.vue', () => ({
  __esModule: true,
  default: {
    props: ['data'],
    methods: { reloadChildren: (node: object) => reloadChildren('own', node) },
    template: '<div data-testid="own-tree">{{ data }}</div>'
  }
}))

import { CustomComponentTarget, OcDrop, OcTree, provideNavScrollArea } from '../../src/compat'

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

  it('passes the wish to reload a node on to either tree', async () => {
    const webTree = {
      props: { data: Array, multiple: Boolean },
      methods: { reloadChildren: (node: object) => reloadChildren('web', node) },
      template: '<div />'
    }
    for (const components of [{}, { OcTree: webTree }]) {
      const wrapper = await mountTree(components)
      ;(wrapper.vm as any).reloadChildren('node')
    }
    expect(reloadChildren.mock.calls).toEqual([
      ['own', 'node'],
      ['web', 'node']
    ])
  })

  describe('OcDrop', () => {
    const shown = vi.fn()
    type Show = (options: { anchorElement: string; move?: boolean }) => void
    const moveTo = (places: string[], getShow: (drop: number) => Show) => {
      let count = 0
      const WebDrop = defineComponent({
        setup: (_, { expose }) => {
          expose({ show: getShow(++count) })
          return () => h('div')
        }
      })
      const { vm } = mount(OcDrop as any, { global: { components: { OcDrop: WebDrop } } })
      shown.mockClear()
      places.forEach((anchorElement) => (vm as any).show({ anchorElement, move: true }))
      return shown.mock.calls
    }

    it('moves the one of a Web that can', () => {
      const calls = moveTo(
        ['a', 'b'],
        (drop) =>
          ({ anchorElement, move }) =>
            shown(drop, anchorElement, move)
      )
      expect(calls).toEqual([
        [1, 'a', true],
        [1, 'b', true]
      ])
    })

    it('opens two in turns without that', () => {
      const calls = moveTo(
        ['a', 'b', 'c'],
        (drop) =>
          ({ anchorElement }) =>
            shown(drop, anchorElement)
      )
      expect(calls).toEqual([
        [2, 'a'],
        [1, 'b'],
        [2, 'c']
      ])
    })
  })

  describe('CustomComponentTarget', () => {
    const OcProgress = defineComponent({ props: ['value', 'max'], render: () => h('div') })
    const extensionPoint = { id: 'progress-bar' }
    const mountBar = (extensionPoint: unknown, active = true) =>
      mount(CustomComponentTarget, {
        props: { extensionPoint, componentProps: { progress: 40, active, updateInterval: 250 } },
        global: { components: { OcProgress } }
      })

    it('shows the progress bar the user picked', () => {
      expect(mountBar(extensionPoint).findComponent(WebTarget).props()).toEqual({
        extensionPoint,
        componentProps: { progress: 40, active: true, updateInterval: 250 }
      })
    })

    it('shows a plain one on a Web without the extension point', () => {
      expect(mountBar(undefined).findComponent(OcProgress).props()).toEqual({ value: 40, max: 100 })
      expect(mountBar(undefined, false).findComponent(OcProgress).exists()).toBe(false)
    })

    it('moves the plain one as fast as it gets updates, unless there are none', async () => {
      const wrapper = mountBar(undefined)
      const bar = wrapper.findComponent(OcProgress)
      expect(bar.classes()).toContain('music-progress-linear')
      expect(bar.attributes('style')).toContain('--music-progress-interval: 250ms')
      await wrapper.setProps({ componentProps: { progress: 40, active: true } })
      expect(bar.classes()).not.toContain('music-progress-linear')
    })
  })

  it.each([
    ['<div class="oc-sidebar-nav-scroll-area" id="inner" />', 'inner'],
    ['', 'web-nav-sidebar']
  ])('has one scroll area in the navigation', (content, expected) => {
    document.body.innerHTML = `<aside id="web-nav-sidebar">${content}</aside>`
    provideNavScrollArea()
    const areas = [...document.querySelectorAll('.oc-sidebar-nav-scroll-area')]
    expect(areas.map(({ id }) => id)).toEqual([expected])
  })
})
