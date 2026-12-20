import { describe, expect, it } from 'vitest'
import { toTrackNodes } from '../../src/components/browser/browserState'
import type { Track } from '../../src/library/types'

const toTracks = (discs: (number | undefined)[]): Track[] =>
  discs.map((disc, index) => ({
    id: `t${index}`,
    title: `Track ${index}`,
    artist: 'Artist',
    album: 'Album',
    number: index + 1,
    disc,
    duration: 100
  }))

const getDividers = (discs: (number | undefined)[]) =>
  toTrackNodes(toTracks(discs)).map(({ subdivider }) => subdivider)

describe('toTrackNodes', () => {
  it('puts the number of the disc above its first track', () => {
    expect(getDividers([1, 1, 2, 2])).toEqual(['Disc 1', undefined, 'Disc 2', undefined])
  })

  it('leaves the disc out for an album with one disc', () => {
    expect(getDividers([1, 1])).toEqual([undefined, undefined])
    expect(getDividers([undefined, undefined])).toEqual([undefined, undefined])
  })

  it('shows a disc that is not the first one, also alone', () => {
    expect(getDividers([2, 2])).toEqual(['Disc 2', undefined])
  })
})
