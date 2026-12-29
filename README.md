<p align="center">
  <img src="docs/site/banner.svg" alt="OpenCloud Music" width="100%">
</p>

<p align="center">
  <a href="https://github.com/dschmidt/opencloud-music/actions/workflows/ci.yml"><img src="https://github.com/dschmidt/opencloud-music/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://opensubsonic.netlify.app/"><img src="https://img.shields.io/badge/API-OpenSubsonic-20434f" alt="OpenSubsonic API"></a>
  <a href="https://opencloud.eu"><img src="https://img.shields.io/badge/OpenCloud-9.3%2B-20434f" alt="OpenCloud 9.3 or newer"></a>
  <a href="#license"><img src="https://img.shields.io/badge/license-AGPL--3.0%20%26%20Apache--2.0-20434f" alt="AGPL 3.0 and Apache 2.0"></a>
</p>

<p align="center">
  <b>Stream the music in your <a href="https://opencloud.eu">OpenCloud</a> with the Subsonic app you already like.</b><br>
  <a href="https://symfonium.app">Symfonium</a>, <a href="https://michaelsapps.dk/playsubapp/">play:Sub</a>, <a href="https://github.com/jeffvli/feishin">Feishin</a>, <a href="https://github.com/ghenry22/substreamer">Substreamer</a> and friends.
</p>

<p align="center">
  <a href="https://dschmidt.github.io/opencloud-music/install">Install</a> ·
  <a href="https://dschmidt.github.io/opencloud-music/connect">Connect a player</a> ·
  <a href="https://dschmidt.github.io/opencloud-music/">Documentation</a> ·
  <a href="https://github.com/dschmidt/opencloud-music/issues">Issues</a>
</p>

## Why you'll like it

- 🎧 **Bring your own player.** Browse by artist, album and genre, search, shuffle, seek, see your cover art.
- 📁 **Your collection is already there.** No import, no scan folder. The music in your OpenCloud simply shows up in your player.
- 🔑 **Your permissions still apply.** You sign in with an OpenCloud app token and only see what you can access.

## Quick start

Your music is already in OpenCloud, so there is nothing to import. With [opencloud-compose](https://github.com/opencloud-eu/opencloud-compose) and OpenCloud 9.3.0 or newer, it's two files and one line.

**1. Add the module** to your opencloud-compose folder:

```bash
curl -fsSL --create-dirs -o "custom/#1.yml" \
  "https://raw.githubusercontent.com/dschmidt/opencloud-music/main/deployments/opencloud-compose/{music,traefik/music}.yml"
```

**2. Append both files to `COMPOSE_FILE`** in your `.env`:

```bash
COMPOSE_FILE=docker-compose.yml:traefik/opencloud.yml:search/tika.yml:custom/music.yml:custom/traefik/music.yml
```

**3. Run `docker compose up -d`.** OpenCloud now has a Music app that plays your collection in the browser.

**4. Connect your player**, the one on your phone for example. The Music app has a page for it, which also shows whether the service is reachable:

<p align="center">
  <br>
  <img src="docs/site/screenshot.png" alt="The page for connecting a player in the Music app" width="720">
  <br><br>
</p>

<table>
  <tr><th align="left">Server</th><td>your OpenCloud address</td></tr>
  <tr><th align="left">Username</th><td>your OpenCloud username</td></tr>
  <tr><th align="left">Password</th><td>an app token from your OpenCloud user settings</td></tr>
</table>

Press play. 🎶

**Prefer another player in the browser?** [Add a web player](docs/site/configuration/web-player.md). [Aonsoku](https://github.com/victoralvesf/aonsoku) and [Feishin](https://github.com/jeffvli/feishin) are ready to use with opencloud-compose, too.

**Want to hear it on your speakers?** [Add OpenCloud Cast](docs/site/configuration/install.md#add-opencloud-cast): the Music app then plays on Chromecasts, AirPlay speakers and the sound card of a Raspberry Pi.

**Not the admin of your OpenCloud?** [Run it standalone](docs/site/configuration/alternative-setups.md#standalone) on your own machine, an account is all you need.

> [!NOTE]
> OpenCloud reads your audio tags through Tika (`search/tika.yml`). If you only enable it now, [index your files once](docs/site/configuration/install.md#2-enable-it).

## How it works

```mermaid
flowchart TD
  A["🎧 Your player"] -- "Subsonic API" --> B["OpenCloud Music"]
  B -- "Graph search, WebDAV streaming" --> C["☁️ OpenCloud"]
```

Every request is translated on the fly, and OpenCloud stays the only place your library lives.

## Good to know

Browsing, search, streaming, cover art and internet radio work today. Playlists, favourites, scrobbling and transcoding don't yet. The [API support](docs/site/developers/api-support.md) page has the full list.

## Contributing

`make docker-up` builds and starts a complete local stack, OpenCloud and two web players included. Architecture and dev workflow are in [AGENTS.md](AGENTS.md), written for coding agents and just as useful for humans.

## License

- [AGPL-3.0](LICENSE), like OpenCloud Web, which the web extension builds on.
- The music service in [`backend/`](backend) is [Apache-2.0](backend/LICENSE).
