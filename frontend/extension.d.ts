/// <reference types="vite/client" />

// FIXME: remove when extension-sdk provides its own types
declare module '@opencloud-eu/extension-sdk' {
  const defineConfig: (config: any) => void
  export { defineConfig }
}

interface Window {
  documentPictureInPicture?: {
    window: Window | null
    requestWindow(options: { width: number; height: number }): Promise<Window>
  }
}
