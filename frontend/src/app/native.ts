import { addPluginListener, invoke, isTauri } from '@tauri-apps/api/core'

/**
 * The native part of the Android app: it plays with the media session of the system, casts and
 * signs in with the account of the OpenCloud app. Everything that is specific to the app is here.
 */
export const hasNativeMedia = () => isTauri() && /Android/i.test(navigator.userAgent)

export const callNative = <T = void>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(`plugin:media|${command}`, args)

/** returns what ends the subscription */
export function onNative<T>(event: string, listener: (payload: T) => void) {
  const subscription = addPluginListener<T>('media', event, listener)
  return () => {
    subscription.then((it) => it.unregister())
  }
}
