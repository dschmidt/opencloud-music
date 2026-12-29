---
sidebar_position: 0.25
slug: /cast
title: Play on other devices
---

# Play on other devices

The **Music** app in OpenCloud can play on the devices around you: Chromecasts,
AirPlay speakers, the sound card of a Raspberry Pi. It does not do that by itself.
[OpenCloud Cast](https://github.com/dschmidt/opencloud-cast) does, a separate
project that you install next to the music service.

With it, the player bar of the Music app gets a cast button. Without it there is
no such button, and nothing else changes.

:::warning[Experimental]

OpenCloud Cast is new. Before its version 1.0 a release may change its settings.
Read the notes of a release before you update.

:::

## What to install

With opencloud-compose, [Add OpenCloud Cast](install.md#add-opencloud-cast) on the
install page has the short way to the speakers of your server. Otherwise pick what
you want to play on, its docs have the steps:

| You want to play on                                                 | Install                            | Steps                                                                                                      |
| ------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| The Chromecasts in the network of your browser                      | the web app `cast`                 | [Only Chromecasts](https://dschmidt.github.io/opencloud-cast/install#only-chromecasts-without-the-service) |
| Speakers of your server: AirPlay, Chromecasts, sound cards, in sync | the cast service with its web apps | [Install](https://dschmidt.github.io/opencloud-cast/install)                                               |

The service plays on the speakers of an
[OwnTone](https://dschmidt.github.io/opencloud-cast/owntone) or an
[MPD](https://dschmidt.github.io/opencloud-cast/mpd). Your users reach those from
everywhere, also from outside your home.
[Devices](https://dschmidt.github.io/opencloud-cast/devices) lists what each kind
of device can do.

The Music app needs OpenCloud Cast 0.1.0 or newer. The players that connect with
an app token, like Aonsoku or a phone app, do not use it: they play where they run.

## What your devices have to reach

A device fetches the song by itself, the browser only tells it what to play. So
the device needs a way to your OpenCloud:

- **A Chromecast** fetches from the address of OpenCloud that your browser uses.
  It has to reach that address, and to trust its certificate: a self-signed one
  does not work.
- **Speakers of the service** fetch from the service, which sends them on to
  OpenCloud. When they do not reach the address of OpenCloud, the service takes
  another one for them, see `CAST_DEVICE_URL` in its docs.
- **A radio station** goes to the device with its own address. The device asks the
  station directly.

Who may use the speakers of the service is a setting of the service, a group of
OpenCloud. The music service has no part in that.
