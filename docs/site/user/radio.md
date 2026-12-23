---
sidebar_position: 1.5
slug: /radio
title: Internet radio
---

# Internet radio

Add a station in your player with its name and the address of its stream. A
homepage is optional. In the Music app of OpenCloud Web, the "Radio" tab on the
left holds your stations: double-click one to play it. Your playlist stays as it
is, double-click a track to go back to it.

Your stations are yours alone. Other Subsonic servers have one list for everybody,
which only admins can change. In OpenCloud every user has their own list, and all
of your players show the same one. It is in your personal space, in the file
`/.apps/music/radio/stations.jspf`.

## The current song

While a station plays, the Music app shows its song with the cover and how far it
is, if the station tells. During the news or between two songs it shows the
station itself.

Click the cover in the player bar to open the station details. They list the songs
that played before, as long as you listened. The list is gone once you close or
reload the page.

- **Many stations don't tell,** or not to a player in the browser. RADIO BOB!,
  FluxFM, Radio Paradise and most stations of Zeno.FM and AzuraCast do.
- **The song can change before you hear it.** A stream arrives with a delay, up to
  about 45 seconds with RADIO BOB!.
- **The browser asks the provider of the station** for the song, and loads the
  cover from its website. Both see your IP address, as the station itself does.

## Change or delete a station

In the Music app, right-click the station. There you can also give it a cover:
upload a picture, or choose one from your files. Uploaded pictures are next to
your stations, in `/.apps/music/radio/covers`.

Feishin shows the buttons for this only to admins of OpenCloud. Without them, use
the Music app or another player, for example Aonsoku. Changing a station in
Feishin also removes its homepage.

## A station doesn't play

Your player connects to the station itself, not through OpenCloud. An app on your
phone or computer plays most stations. A web player has to follow the rules of the
browser:

- The station has to offer its stream over `https://`.
- Feishin also needs the permission of the station to play it on another website.
  If it stays silent there, try Aonsoku, which works without.
