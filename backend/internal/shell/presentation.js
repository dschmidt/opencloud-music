// The Presentation API for cast: URLs, where the web view has none. The shell finds the devices
// and talks to them. Beyond the standard, a request lists the receivers and starts on one of
// them, because there is no picker of a browser here.
;(() => {
  if ('PresentationRequest' in window) {
    return
  }
  const api = '/api/presentation/'

  class Connection extends EventTarget {
    constructor(url, receiver) {
      super()
      this.url = url
      this.id = ''
      this.state = 'connecting'
      this.binaryType = 'arraybuffer'
      this.onmessage = this.onclose = this.onterminate = this.onconnect = null
      this.opened = new Promise((resolve, reject) => {
        const query = new URLSearchParams({ receiver, url })
        this.events = new EventSource(`${api}connections?${query}`)
        this.events.addEventListener('open-connection', ({ data }) => {
          this.id = data
          this.state = 'connected'
          resolve(this)
        })
        this.events.addEventListener('refused', ({ data }) => {
          this.finish('closed')
          reject(new DOMException(data, 'OperationError'))
        })
        this.events.addEventListener('message', ({ data }) =>
          this.emit('message', new MessageEvent('message', { data }))
        )
        this.events.onerror = () => {
          const wasOpen = this.state === 'connected'
          this.finish('closed')
          if (wasOpen) {
            this.emit('close', new Event('close'))
          } else {
            reject(new DOMException('The shell did not answer', 'OperationError'))
          }
        }
      })
    }

    emit(name, event) {
      this[`on${name}`]?.(event)
      this.dispatchEvent(event)
    }

    finish(state) {
      this.events.close()
      this.state = state
    }

    post(path, body) {
      return fetch(`${api}connections/${this.id}/${path}`, { method: 'POST', body })
    }

    send(message) {
      if (this.state !== 'connected') {
        throw new DOMException('The connection is not open', 'InvalidStateError')
      }
      this.post('messages', message).catch(() => undefined)
    }

    close() {
      if (this.state !== 'connected') {
        return
      }
      this.finish('closed')
      this.emit('close', new Event('close'))
    }

    terminate() {
      if (this.state !== 'connected') {
        return
      }
      this.post('terminate').catch(() => undefined)
      this.finish('terminated')
      this.emit('terminate', new Event('terminate'))
    }
  }

  class Receivers extends EventTarget {
    constructor() {
      super()
      this.value = []
      this.onchange = null
      this.ready = new Promise((resolve) => {
        new EventSource(`${api}receivers`).addEventListener('receivers', ({ data }) => {
          this.value = JSON.parse(data)
          resolve(this)
          const event = new Event('change')
          this.onchange?.(event)
          this.dispatchEvent(event)
        })
      })
    }
  }
  let receivers

  class Availability extends EventTarget {
    constructor(list) {
      super()
      this.onchange = null
      this.value = list.value.length > 0
      list.addEventListener('change', () => {
        const value = list.value.length > 0
        if (value !== this.value) {
          this.value = value
          const event = new Event('change')
          this.onchange?.(event)
          this.dispatchEvent(event)
        }
      })
    }
  }

  window.PresentationRequest = class PresentationRequest extends EventTarget {
    constructor(urls) {
      super()
      this.url = [urls].flat().find((url) => String(url).startsWith('cast:'))
      if (!this.url) {
        throw new DOMException('Only cast: URLs can be presented here', 'NotSupportedError')
      }
      this.onconnectionavailable = null
    }

    /** not in the standard: the devices, as a list that tells when it changes */
    getReceivers() {
      receivers ??= new Receivers()
      return receivers.ready
    }

    async getAvailability() {
      return new Availability(await this.getReceivers())
    }

    /** the standard knows no receiver here: the browser asks the user for one */
    start(receiver) {
      if (!receiver) {
        return Promise.reject(new DOMException('No receiver was picked', 'NotAllowedError'))
      }
      return new Connection(this.url, receiver).opened
    }

    reconnect() {
      return Promise.reject(new DOMException('No presentation to come back to', 'NotFoundError'))
    }
  }
})()
