import '@opencloud-eu/extension-sdk/tailwind.css'
import {
  defineWebApplication,
  type AppMenuItemExtension,
  type ApplicationInformation,
  type Extension
} from '@opencloud-eu/web-pkg'
import { urlJoin } from '@opencloud-eu/web-client'
import { computed } from 'vue'
import iconUrl from './assets/icon.svg'
import { progressBarExtensionPoint } from './progressBar'
import ComingSoon from './views/ComingSoon.vue'
import Music from './views/Music.vue'

const appId = 'music'

const appInfo = {
  name: 'Music',
  id: appId,
  icon: { src: iconUrl }
} satisfies ApplicationInformation

const meta = { authContext: 'hybrid', hasSideBar: false }

const placeholderRoutes = [
  {
    name: `${appId}-index`,
    path: '/',
    alias: '/connect',
    component: Music,
    props: { placeholder: true },
    meta
  }
]

const routes = [
  { name: `${appId}-index`, path: '/', component: ComingSoon, meta },
  { name: `${appId}-connect`, path: '/connect', component: Music, meta }
]

export default defineWebApplication({
  setup() {
    const menuItem: AppMenuItemExtension = {
      id: `app.${appInfo.id}.menuItem`,
      type: 'appMenuItem',
      label: () => appInfo.name,
      icon: appInfo.icon,
      priority: 50,
      path: urlJoin(appInfo.id)
    }

    return {
      appInfo,
      routes: progressBarExtensionPoint ? routes : placeholderRoutes,
      extensions: computed<Extension[]>(() => [menuItem])
    }
  }
})
