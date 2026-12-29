---
sidebar_position: 0.15
slug: /cast
title: Add OpenCloud Cast
---

# Add OpenCloud Cast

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

The music service has to be [installed](install.md) first.

## 1. Add the module

In your opencloud-compose folder:

```bash
curl -fsSL --create-dirs -o "custom/#1.yml" \
  "https://raw.githubusercontent.com/dschmidt/opencloud-cast/main/deployments/opencloud-compose/{cast,traefik/cast}.yml"
```

## 2. Enable it

Append both files to `COMPOSE_FILE` in your `.env`:

```bash
COMPOSE_FILE=<what is already there>:custom/cast.yml:custom/traefik/cast.yml
```

## 3. Say who may use the devices

In the same file:

```bash
CAST_GROUP_ID=<the ID of the group>
```

Nobody may use the devices until you name a group. Its members may use all of
them.

## 4. Add your speakers

Also in `.env`. Pick what you have, or combine them.

An [OwnTone](https://dschmidt.github.io/opencloud-cast/owntone) server, which
plays on AirPlay speakers, Chromecasts and its own sound card, several at once:

```bash
CAST_OWNTONE_URLS=http://192.168.0.10:3689
```

The same one with a name of your choice in the menu:

```bash
CAST_OWNTONE_URLS=Home=http://192.168.0.10:3689
```

An [MPD](https://dschmidt.github.io/opencloud-cast/mpd), which is enough for a
single speaker like a Raspberry Pi:

```bash
CAST_MPD_ADDRS=Kitchen=192.168.0.11:6600
```

An MPD that asks for a password:

```bash
CAST_MPD_ADDRS=Kitchen=secret@192.168.0.11:6600
```

Several devices, separated by commas. Each needs a name and is a device of its
own in the menu:

```bash
CAST_OWNTONE_URLS=Home=http://192.168.0.10:3689,Office=http://192.168.0.20:3689
CAST_MPD_ADDRS=Kitchen=192.168.0.11:6600,Garage=secret@192.168.0.12:6600
```

## 5. Start it

```bash
docker compose up -d
```

The player bar of the Music app now has a cast button.

The [install page of OpenCloud Cast](https://dschmidt.github.io/opencloud-cast/install)
has the details: where to find the ID of a group, your own reverse proxy, and how
to check that it works. [Devices](https://dschmidt.github.io/opencloud-cast/devices)
lists what each kind of device can do.

The Music app needs OpenCloud Cast 0.1.0 or newer. The players that connect with
an app token, like Aonsoku or a phone app, do not use it: they play where they run.

## Only Chromecasts

For the Chromecasts in the network of your browser you need no service and no
group, the web app `cast` alone does it:
[Only Chromecasts](https://dschmidt.github.io/opencloud-cast/install#only-chromecasts-without-the-service).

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
