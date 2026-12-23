import './navigation.css'
import { CustomComponentTarget, progressBarExtensionPoint } from '@opencloud-eu/web-pkg'
import {
  defineAsyncComponent,
  getCurrentInstance,
  h,
  resolveComponent,
  type FunctionalComponent
} from 'vue'

export { default as PointerMenu } from './PointerMenu.vue'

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

// an older Web scrolls the whole navigation
export const findNavScroller = (element: Element) =>
  element.closest('.oc-sidebar-nav-scroll-area, #web-nav-sidebar')
