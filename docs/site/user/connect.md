---
sidebar_position: 1
slug: /connect
title: Connect a player
---

# Connect a player

Any player that speaks Subsonic or OpenSubsonic works, for example
[Symfonium](https://symfonium.app), [play:Sub](https://michaelsapps.dk/playsubapp/),
[Feishin](https://github.com/jeffvli/feishin) or
[Substreamer](https://github.com/ghenry22/substreamer). The music service has to be
[installed](../configuration/install.md) on your OpenCloud, or you run it
[standalone](../configuration/alternative-setups.md#standalone), which works without
admin access.

Prefer the browser? Open the **Music** app in OpenCloud. An admin can also
[add another web player](../configuration/web-player.md).

## 1. Create an app token

Your player signs in with an app token instead of your OpenCloud password. In
OpenCloud, open the user settings, go to **App Tokens** and generate a new one.

The token is a phrase of several words. Copy all of it, including the spaces. It
is shown only once.

## 2. Add the server in your player

| Field | Value |
|---|---|
| Server | your OpenCloud address, like `https://cloud.example.com` |
| Type | **OpenSubsonic** (or Subsonic) |
| Username | your OpenCloud username |
| Password | the app token |

If your admin set up a separate domain for music, use that as the server. If you
run the service standalone, use the address of your own machine.

## What to expect

Your player shows the audio files you can access in OpenCloud, sorted by the
artist, album and genre stored in the files. Files without an artist, like voice
recordings, are left out. New uploads appear after a few seconds.

[Internet radio](radio.md) stations are saved in your OpenCloud. Playlists,
favourites, ratings and play counts are not saved yet.
[API support](../developers/api-support.md) has the full list.

Doesn't connect? See [Troubleshooting](troubleshooting.md).
