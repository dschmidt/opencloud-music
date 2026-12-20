import { shallowRef, unref } from 'vue'

/** the window of the player that stays on top of all others, while it is open */
export const playerWindow = shallowRef<Window>()

/** only Chromium opens such a window so far */
export const canOpenPlayerWindow = () => !!window.documentPictureInPicture

export async function togglePlayerWindow() {
  const open = unref(playerWindow)
  if (open) {
    open.close()
    return
  }
  const opened = await window.documentPictureInPicture?.requestWindow({ width: 420, height: 84 })
  if (!opened) {
    return
  }
  copyLook(opened.document)
  const followTheme = new MutationObserver((mutations) =>
    mutations.forEach(({ attributeName }) => copyAttribute(opened.document, attributeName!))
  )
  followTheme.observe(document.documentElement, { attributes: true })
  opened.addEventListener(
    'pagehide',
    () => {
      followTheme.disconnect()
      playerWindow.value = undefined
    },
    { once: true }
  )
  playerWindow.value = opened
}

function copyAttribute(target: Document, name: string) {
  const value = document.documentElement.getAttribute(name)
  if (value === null) {
    target.documentElement.removeAttribute(name)
    return
  }
  target.documentElement.setAttribute(name, value)
}

function copyLook(target: Document) {
  for (const { name } of document.documentElement.attributes) {
    copyAttribute(target, name)
  }
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    const media = sheet.media.mediaText
    if (sheet.href) {
      const link = target.createElement('link')
      Object.assign(link, { rel: 'stylesheet', href: sheet.href, media })
      target.head.append(link)
      continue
    }
    const style = target.createElement('style')
    style.textContent = [...sheet.cssRules].map(({ cssText }) => cssText).join('\n')
    style.media = media
    target.head.append(style)
  }
}
