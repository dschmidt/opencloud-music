/**
 * The contract between OpenCloud Cast and the apps that play on other devices.
 *
 * An app that plays media only needs this file: it renders the button of
 * {@link castButtonExtensionPoint} and talks to the session it gets back. It
 * never learns which kind of device plays. A provider, like one for Google
 * Cast or for the speakers of the backend, registers itself at
 * {@link castProviderExtensionPoint}.
 *
 * The contract only grows: fields get added, none change their meaning. A
 * change that breaks apps gets a new extension point ID.
 */
import type { CustomComponentExtension, Extension, ExtensionPoint } from '@opencloud-eu/web-pkg'
import type { Component, Ref } from 'vue'

/** what an app wants to play, a device that cannot play it is not offered */
export type CastKind = 'audio' | 'video' | 'image'

/**
 * A device, or a group of devices that play together. Or a way to one: a provider that cannot
 * list its devices offers one target with `picker`.
 */
export interface CastTarget {
  /** unique within its provider */
  id: string
  name: string
  /** a second line below the name, like the kind of device */
  description?: string
  /** what this device can play: a speaker only takes `audio` */
  kinds: CastKind[]
  /**
   * Connecting opens a picker of the browser with the devices. Picking the target again while it
   * is connected opens that picker again, for another device.
   */
  picker?: boolean
}

/**
 * Something to show or play. The device fetches it by itself, or the provider does that for it:
 * the address has to work from another machine and must not need more authentication than it
 * carries, so no cookie and no header. A signed URL does, and so does one with credentials in
 * it: a provider keeps such an address from the device where it can, and may refuse one that
 * does not lead to OpenCloud. Two media with the same `url` are the same media.
 */
export interface CastMedia {
  url: string
  mimeType: string
  /** what the media is called, where the device names what it plays */
  title?: string
  /** a line of text to show with the media, where the device can */
  caption?: string
  /** a picture for media that has none of its own, like the cover of a song */
  imageUrl?: string
  /** how long media that takes time is, in seconds, where that is known */
  duration?: number
}

export interface CastShowOptions {
  /** where media that takes time starts, in seconds */
  position?: number
  /** media that takes time starts by itself, unless this is false */
  autoplay?: boolean
}

/**
 * - `loading`: the device fetches the media
 * - `playing`: it plays
 * - `paused`: it waits where it got paused
 * - `ended`: it played the media to its end
 * - `failed`: it cannot play the media
 */
export type CastPlaybackStatus = 'loading' | 'playing' | 'paused' | 'ended' | 'failed'

/** how media that takes time is doing on the device, like a song or a video */
export interface CastPlaybackState {
  /** the media in question, as it was handed to `show` or `setNext`: compare its `url` */
  media: CastMedia
  status: CastPlaybackStatus
  /** where the media was at the time `at`, in seconds: it moves on by itself while it plays */
  position: number
  /** ms since the epoch, by the clock of this page */
  at: number
}

/**
 * Steers media that takes time. A command only asks: what happened on the device comes back as
 * the state, also when someone else steers the device.
 */
export interface CastPlayback {
  /** null while the device is on nothing that this session handed it */
  state: Readonly<Ref<CastPlaybackState | null>>
  /** of the device: 0 is silent, 1 is full */
  volume: Readonly<Ref<number>>
  play(): Promise<void>
  pause(): Promise<void>
  /** in seconds */
  seek(position: number): Promise<void>
  /** lets go of the media, the connection stays */
  stop(): Promise<void>
  /** 0 is silent, 1 is full */
  setVolume(volume: number): Promise<void>
  /**
   * What the device goes on with by itself when it is through with the current media, nothing
   * without a media. The state names that media then. A device that cannot do that has no
   * `setNext`: it reports `ended`, and the app shows what comes next. The last call counts.
   * When a call fails the device keeps what it had, so it can still go on with media that the
   * app does not expect any more.
   */
  setNext?(media?: CastMedia): Promise<void>
}

/**
 * - `ended`: someone ended the session, by picking another target or this device
 * - `lost`: it ended by itself: the device is gone, or something else took it over
 */
export type CastSessionClose = 'ended' | 'lost'

/**
 * The connection to one target. It lasts while the page does: what a device plays on after the
 * page is gone is not part of this contract.
 */
export interface CastSession {
  target: CastTarget
  /**
   * Why the session is over, null while it lasts. A provider sets it before the session leaves
   * `CastProvider.session`, and `playback.state` still tells what the device did last then: an
   * app that goes on by itself after `ended` knows where, and whether anything played.
   */
  closed: Readonly<Ref<CastSessionClose | null>>
  /** shows the media on the device, in place of what it showed before */
  show?(media: CastMedia, options?: CastShowOptions): Promise<void>
  /** steers the media that `show` handed over, for targets that play media that takes time */
  playback?: CastPlayback
  end(): Promise<void>
}

export interface CastProvider {
  /** shown above its targets when there is more than one provider */
  name: string
  /** an icon of OpenCloud Web for where the targets are, a cloud without one */
  icon?: string
  /**
   * `connecting` from the moment the user picks a target until its session is there. Connecting
   * to one device can stop another one, so an app notes what plays when that starts.
   */
  state: Readonly<Ref<'unavailable' | 'available' | 'connecting' | 'connected'>>
  targets: Readonly<Ref<CastTarget[]>>
  /** a provider has one session at a time */
  session: Readonly<Ref<CastSession | null>>
  /**
   * Connects to a target. A session with another target of this provider closes as `ended`
   * then, without a call of `end`. Sessions of other providers are not its business: whoever
   * calls `connect` ends them, after the new session is there, so nothing plays in between.
   * Connecting to the connected target answers its session, unless the target is a `picker`.
   */
  connect(target: CastTarget): Promise<CastSession>
  /** looks for targets again, the button asks for it when it appears and when its menu opens */
  refresh?(): Promise<void>
  /** settings of the connected target, like the rooms of a multiroom system */
  panel?: Component
}

export interface CastProviderExtension extends Extension {
  type: 'castProvider'
  provider: CastProvider
}

/** what a provider registers at */
export const castProviderExtensionPoint: ExtensionPoint<CastProviderExtension> = {
  id: 'opencloud-cast.provider',
  extensionType: 'castProvider',
  multiple: true
}

/** the props an app passes to the button */
export interface CastButtonProps {
  kind: CastKind
  /** how the app names playing on this device, like "This browser" */
  localLabel?: string
}

/**
 * The button with the menu of devices. An app renders it with
 * `<custom-component-target :extension-point="castButtonExtensionPoint" :component-props="{ kind: 'audio' }" />`.
 * Nothing shows without OpenCloud Cast, or while no device can play the kind.
 */
export const castButtonExtensionPoint: ExtensionPoint<CustomComponentExtension> = {
  id: 'opencloud-cast.button',
  extensionType: 'customComponent',
  multiple: false
}
