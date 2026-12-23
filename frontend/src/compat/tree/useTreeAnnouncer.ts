import { inject, InjectionKey, provide } from 'vue'

type Announce = (message: string, item: symbol) => void

const treeAnnouncerKey: InjectionKey<Announce> = Symbol('ocTreeAnnouncer')

/** the tree has one announcer for all its items */
export function provideTreeAnnouncer(announce: (message: string) => void) {
  let announcingItem: symbol | undefined

  provide(treeAnnouncerKey, (message, item) => {
    if (message) {
      announcingItem = item
      announce(message)
      return
    }
    // an item clearing its message must not clear the one of another item
    if (announcingItem === item) {
      announcingItem = undefined
      announce('')
    }
  })
}

export function useTreeAnnouncer() {
  return inject(treeAnnouncerKey, undefined)
}
