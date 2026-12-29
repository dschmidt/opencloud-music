---
sidebar_position: 0.1
slug: /install
title: Install
---

# Install

Your music is already in OpenCloud, so there is nothing to import. With
[opencloud-compose](https://github.com/opencloud-eu/opencloud-compose) you add two
files to your setup, and your collection shows up in your player.

Not using opencloud-compose? See [Alternative setups](alternative-setups.md).

:::info[Requires OpenCloud 9.3.0 or newer]

If yours is older, update opencloud-compose first.

:::

## 1. Add the module

In your opencloud-compose folder:

```bash
curl -fsSL --create-dirs -o "custom/#1.yml" \
  "https://raw.githubusercontent.com/dschmidt/opencloud-music/main/deployments/opencloud-compose/{music,traefik/music}.yml"
```

Behind [your own reverse proxy](#behind-your-own-reverse-proxy), another Traefik
included:

```bash
curl -fsSL --create-dirs -o custom/music.yml \
  "https://raw.githubusercontent.com/dschmidt/opencloud-music/main/deployments/opencloud-compose/music.yml"
```

Git ignores the `custom` folder, so updates of opencloud-compose leave it alone.

## 2. Enable it

Append both files to `COMPOSE_FILE` in your `.env`, and keep everything that is
already there:

```bash
COMPOSE_FILE=docker-compose.yml:traefik/opencloud.yml:search/tika.yml:custom/music.yml:custom/traefik/music.yml
```

Behind your own reverse proxy:

```bash
COMPOSE_FILE=docker-compose.yml:external-proxy/opencloud.yml:search/tika.yml:custom/music.yml
```

:::note[Make sure Tika is enabled]

OpenCloud reads artist, album and genre through Tika, that is `search/tika.yml` in
the line above. If you only add it now, let OpenCloud read your existing files once
after step 3:

```bash
docker compose exec opencloud opencloud search index --all-spaces --force-rescan
```

:::

:::tip[Recommended: imagor for cover art]

OpenCloud can make its thumbnails with
[imagor](https://docs.opencloud.eu/docs/admin/configuration/integrations/thumbnailer),
which reads cover art that the built-in generator refuses. It is part of
opencloud-compose. Add `thumbnails/imagor.yml` **before** `custom/music.yml`:

```bash
COMPOSE_FILE=docker-compose.yml:traefik/opencloud.yml:search/tika.yml:thumbnails/imagor.yml:custom/music.yml:custom/traefik/music.yml
```

:::

## 3. Start it

```bash
docker compose up -d
```

That's it. OpenCloud has a **Music** app in its menu now, which plays your
collection in the browser.

To listen in another app, [connect a player](../user/connect.md). You can also
[add another web player](web-player.md).

## Add OpenCloud Cast

Optional: with [OpenCloud Cast](https://github.com/dschmidt/opencloud-cast) the
Music app plays on your speakers and Chromecasts. It is a module of its own, added
the same way.

**1. Add its module**, in your opencloud-compose folder:

```bash
curl -fsSL --create-dirs -o "custom/#1.yml" \
  "https://raw.githubusercontent.com/dschmidt/opencloud-cast/main/deployments/opencloud-compose/{cast,traefik/cast}.yml"
```

**2. Append both files to `COMPOSE_FILE`** in your `.env`:

```bash
COMPOSE_FILE=<what is already there>:custom/cast.yml:custom/traefik/cast.yml
```

**3. Say who may play and where**, in the same file:

```bash
CAST_GROUP_ID=<the ID of the group whose members may use the devices>
CAST_OWNTONE_URLS=http://192.168.0.10:3689
```

Nobody may use the devices without a group. The second line names an
[OwnTone](https://dschmidt.github.io/opencloud-cast/owntone) server, which plays
on AirPlay speakers, Chromecasts and its own sound card. For a single speaker an
[MPD](https://dschmidt.github.io/opencloud-cast/mpd) is enough:
`CAST_MPD_ADDRS=192.168.0.10:6600`.

**4. Run `docker compose up -d`.** The player bar of the Music app now has a cast
button.

The [install page of OpenCloud Cast](https://dschmidt.github.io/opencloud-cast/install)
has the details: where to find the ID of a group, your own reverse proxy, and how
to check that it works. [Play on other devices](cast.md) says what your devices
have to reach.

## Options

Set these in your `.env` if you need them:

| Variable           | Purpose                                                                                       | Default               |
| ------------------ | --------------------------------------------------------------------------------------------- | --------------------- |
| `MUSIC_DOMAIN`     | Serve players on a separate domain, for example `music.example.com`. Needs its own DNS entry. | your OpenCloud domain |
| `MUSIC_DOCKER_TAG` | Image version: `latest` is the newest release, `main` the current development state.          | `latest`              |

Players always call `/rest/` on the server, that is fixed by the Subsonic API.
With `MUSIC_DOMAIN` set, `/rest/` is no longer served on your OpenCloud domain.

## Update

`docker compose up -d` alone keeps the version you have. Get the newest release with:

```bash
docker compose pull music && docker compose up -d
```

OpenCloud restarts if there is a new version.

To decide yourself when the version changes, set it in your `.env`:

```bash
MUSIC_DOCKER_TAG=1.0.0
```

## Behind your own reverse proxy

Leave out `custom/traefik/music.yml` and send two paths on your OpenCloud domain to
port 9111 of the `music` service, and everything else to OpenCloud as before.
`/rest/` is for players, `/api/music/` for the app in OpenCloud Web.

An example for another Traefik, as a file of your own in `custom` that you append to
`COMPOSE_FILE`. `web` and `websecure` stand for the network and the entrypoint of
your Traefik, and yours may need more settings, for TLS for instance:

```yaml
services:
  music:
    networks:
      - web
    labels:
      traefik.enable: "true"
      traefik.http.routers.music.entrypoints: websecure
      traefik.http.routers.music.rule: Host(`${OC_DOMAIN}`) && PathPrefix(`/rest/`)
      traefik.http.routers.music-web.entrypoints: websecure
      traefik.http.routers.music-web.rule: Host(`${OC_DOMAIN}`) && PathPrefix(`/api/music/`)
```

Caddy and nginx need port 9111 of the `music` service published, as
`external-proxy/opencloud.yml` does it for OpenCloud.

Caddy:

```
cloud.example.com {
	@music path /rest/* /api/music/*
	reverse_proxy @music 127.0.0.1:9111

	reverse_proxy 127.0.0.1:9200
}
```

nginx, next to your existing `location /`:

```nginx
location ~ ^/(rest|api/music)/ {
    proxy_pass http://127.0.0.1:9111;
    proxy_set_header Host $host;
    proxy_buffering off;
}
```
