import { azuraCastApi, azuraCastEvents } from './azuraCast'
import { icecast } from './icecast'
import { icy } from './icy'
import type { NowPlayingProvider } from './nowPlayingProvider'
import { quantumCast } from './quantumCast'
import { zeno } from './zeno'

/** the best one first, the next one takes over when it fails */
export const nowPlayingProviders: NowPlayingProvider[] = [
  quantumCast,
  zeno,
  azuraCastEvents,
  azuraCastApi,
  icecast,
  icy
]
