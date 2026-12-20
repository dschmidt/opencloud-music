// @ts-expect-error the shared module has no default export of its own
import webPkg from '@opencloud-eu/web-pkg'
import type { Component } from 'vue'
import type { CustomComponentExtension, ExtensionPoint } from '@opencloud-eu/web-pkg'

// web-pkg 9.0.0 knows neither `progressBarExtensionPoint` nor the `componentProps` of
// `CustomComponentTarget`: both are read from the module OpenCloud Web hands over at runtime.
const shared = webPkg as Record<string, unknown> | undefined

export const progressBarExtensionPoint = shared?.progressBarExtensionPoint as
  ExtensionPoint<CustomComponentExtension> | undefined

export const progressBarTarget = progressBarExtensionPoint
  ? (shared?.CustomComponentTarget as Component | undefined)
  : undefined
