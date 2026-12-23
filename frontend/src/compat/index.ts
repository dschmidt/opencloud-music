import './navigation.css'
import {
  createVirtualCursorElement,
  CustomComponentTarget,
  progressBarExtensionPoint
} from '@opencloud-eu/web-pkg'
import type { OcDrop } from '@opencloud-eu/design-system/components'
import {
  defineAsyncComponent,
  getCurrentInstance,
  h,
  resolveComponent,
  type FunctionalComponent
} from 'vue'

const OwnTree = defineAsyncComponent(() => import('./tree/OcTree.vue'))

export const OcTree: FunctionalComponent<any> = (_, { attrs, slots }) => {
  const webTree: any = getCurrentInstance()?.appContext.components.OcTree
  return h(webTree?.props?.multiple ? webTree : OwnTree, attrs, slots)
}
OcTree.inheritAttrs = false

interface ProgressBarProps {
  progress: number | null
  active: boolean
  updateInterval?: number
}

export const ProgressBar: FunctionalComponent<ProgressBarProps> = (props) => {
  if (progressBarExtensionPoint) {
    return h(CustomComponentTarget as any, {
      extensionPoint: progressBarExtensionPoint,
      componentProps: { ...props }
    })
  }
  return props.active
    ? h(resolveComponent('OcProgress') as any, {
        value: props.progress ?? 0,
        max: 100,
        size: 'xsmall',
        'aria-hidden': 'true'
      })
    : null
}
ProgressBar.props = ['progress', 'active', 'updateInterval']

export function showAtPointer(
  menu: InstanceType<typeof OcDrop> | null | undefined,
  event: MouseEvent
) {
  if (!menu) {
    return
  }
  const isOpen = !!document.getElementById(menu.$props.dropId ?? '')
  const show = () => menu.show({ anchorElement: createVirtualCursorElement(event), move: true })
  show()
  if (isOpen) {
    // instead of moving the menu, an older Web closes it in the next frame
    requestAnimationFrame(show)
  }
}

// an older Web scrolls the whole navigation
export const findNavScroller = (element: Element) =>
  element.closest('.oc-sidebar-nav-scroll-area, #web-nav-sidebar')
