import { urlJoin } from '@opencloud-eu/web-client'
import { useConfigStore } from '@opencloud-eu/web-pkg'

/** a proxy or OpenCloud may answer in place of the service, with a policy that blocks the stations */
const TITLE = 'OpenCloud Music Radio'

function loadPage(url: string) {
  const frame = document.createElement('iframe')
  frame.src = url
  frame.hidden = true
  frame.setAttribute('aria-hidden', 'true')
  frame.dataset.testid = 'music-radio-page'
  return new Promise<HTMLIFrameElement>((resolve) => {
    frame.addEventListener('load', () => resolve(frame), { once: true })
    document.body.append(frame)
  })
}

/**
 * Creates the audio element for stations. OpenCloud only allows media of its own origin in its
 * pages, so the element lives in an empty page of the music service, which allows more.
 * `onPage` gets the window of that page.
 */
export function useStationAudio(onPage: (page: Window) => void) {
  const configStore = useConfigStore()

  return async () => {
    const url = urlJoin(configStore.serverUrl, 'api/music/radio')
    // a page from somewhere else, e.g. a dev server, neither has the policy of OpenCloud nor access to the frame
    if (new URL(url).origin !== window.location.origin) {
      return new Audio()
    }
    const frame = await loadPage(url)
    const { contentDocument, contentWindow } = frame
    if (contentDocument?.title !== TITLE || !contentWindow) {
      frame.remove()
      throw new Error(`${url} could not be loaded`)
    }
    onPage(contentWindow)
    return contentDocument.createElement('audio')
  }
}
