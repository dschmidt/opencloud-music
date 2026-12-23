import { icecast } from './icecast'
import { icy } from './icy'
import { quantumCast } from './quantumCast'
import type { NowPlayingProvider } from './nowPlayingProvider'

/** the best one first: the first one that knows the station gets asked from then on */
export const nowPlayingProviders: NowPlayingProvider[] = [quantumCast, icecast, icy]
