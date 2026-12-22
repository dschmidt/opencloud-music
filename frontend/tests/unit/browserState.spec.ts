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

const getDiscs = (discs: (number | undefined)[]) =>
  toTrackNodes(toTracks(discs)).map(({ disc }) => disc)

describe('toTrackNodes', () => {
  it('begins a disc with its first track', () => {
    expect(getDiscs([1, 1, 2, 2])).toEqual([1, undefined, 2, undefined])
  })

  it('leaves the disc out for an album with one disc', () => {
    expect(getDiscs([1, 1])).toEqual([undefined, undefined])
    expect(getDiscs([undefined, undefined])).toEqual([undefined, undefined])
  })

  it('shows a disc that is not the first one, also alone', () => {
    expect(getDiscs([2, 2])).toEqual([2, undefined])
  })
})
