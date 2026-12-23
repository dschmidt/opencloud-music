// TODO: delete this folder once OpenCloud 9.3 is no longer supported, see https://github.com/dschmidt/opencloud-music/issues/118
import './navigation.css'
import './progressBar.css'
import { CustomComponentTarget as WebComponentTarget } from '@opencloud-eu/web-pkg'
import type { OcDrop as WebDrop } from '@opencloud-eu/design-system/components'
import {
  defineAsyncComponent,
  defineComponent,
  getCurrentInstance,
  h,
  ref,
  resolveComponent,
  unref,
  type FunctionalComponent
} from 'vue'
import OcDropShim from './OcDropShim.vue'

const OwnTree = defineAsyncComponent(() => import('./tree/OcTree.vue'))

export const OcTree: any = defineComponent({
  inheritAttrs: false,
  setup(_, { attrs, slots, expose }) {
    const tree = ref<any>()
    expose({ reloadChildren: (node: object) => unref(tree)?.reloadChildren(node) })
    const webTree: any = getCurrentInstance()?.appContext.components.OcTree
    const component = webTree?.props?.multiple ? webTree : OwnTree
    return () => h(component, { ...attrs, ref: tree }, slots)
  }
})

export const OcDrop = OcDropShim as unknown as typeof WebDrop

interface ProgressBarTargetProps {
  // an older Web has no extension point for the progress bar
  extensionPoint: unknown
  componentProps: { progress: number | null; active: boolean; updateInterval?: number }
}

const ProgressBarTarget: FunctionalComponent<ProgressBarTargetProps> = (props) => {
  if (props.extensionPoint) {
    return h(WebComponentTarget as any, { ...props })
  }
  const { active, progress, updateInterval } = props.componentProps
  return active
    ? h(resolveComponent('OcProgress') as any, {
        value: progress ?? 0,
        max: 100,
        size: 'xsmall',
        'aria-hidden': 'true',
        ...(updateInterval !== undefined && {
          class: 'music-progress-linear',
          style: { '--music-progress-interval': `${updateInterval}ms` }
        })
      })
    : null
}
ProgressBarTarget.props = ['extensionPoint', 'componentProps']
export const CustomComponentTarget = ProgressBarTarget

export function provideNavScrollArea() {
  const nav = document.querySelector('#web-nav-sidebar')
  if (nav && !nav.querySelector('.oc-sidebar-nav-scroll-area')) {
    nav.classList.add('oc-sidebar-nav-scroll-area')
  }
}
