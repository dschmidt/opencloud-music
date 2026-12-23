import { shallowRef, unref } from 'vue'

export interface StandaloneConfig {
  /** fills in the address of the server on the sign-in page */
  serverUrl?: string
}

const config = shallowRef<StandaloneConfig>()

export const setStandaloneConfig = (value: StandaloneConfig | undefined) => {
  config.value = value
}

/** whether the player signs in to a server of its own, instead of using the one of OpenCloud Web */
export const isStandalone = () => !!unref(config)

export const getStandaloneConfig = () => unref(config)
