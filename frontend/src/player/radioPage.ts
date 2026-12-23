import { urlJoin } from '@opencloud-eu/web-client'
import { useConfigStore } from '@opencloud-eu/web-pkg'

type RadioPage = Window & typeof globalThis

let page: Promise<RadioPage> | undefined

/** a proxy or OpenCloud may answer in place of the service, with a policy that blocks the stations */
const TITLE = 'OpenCloud Music Radio'

async function loadPage(url: string) {
  const frame = document.createElement('iframe')
  frame.src = url
  frame.hidden = true
  frame.setAttribute('aria-hidden', 'true')
  frame.dataset.testid = 'music-radio-page'
  await new Promise((resolve) => {
    frame.addEventListener('load', resolve, { once: true })
    document.body.append(frame)
  })
  if (frame.contentDocument?.title !== TITLE || !frame.contentWindow) {
    frame.remove()
    throw new Error(`${url} could not be loaded`)
  }
  return frame.contentWindow as RadioPage
}

/**
 * The window that reaches the stations. OpenCloud only allows its own origin in its pages, so
 * this is an empty page of the music service, which allows more.
 */
export function useRadioPage() {
  const configStore = useConfigStore()

  return () => {
    const url = urlJoin(configStore.serverUrl, 'api/music/radio')
    // a page from somewhere else, e.g. a dev server, neither has the policy of OpenCloud nor access to the frame
    if (new URL(url).origin !== window.location.origin) {
      return Promise.resolve(window)
    }
    page ??= loadPage(url).catch((error) => {
      page = undefined
      throw error
    })
    return page
  }
}
