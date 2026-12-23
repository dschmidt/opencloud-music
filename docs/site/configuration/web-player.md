---
sidebar_position: 0.2
slug: /web-player
title: Add a web player
---

# Add a web player

The **Music** app in OpenCloud plays your collection in the browser. If you prefer
another web player, add one of these as a container. It already knows your server, so everyone just signs in with
their username and an [app token](../user/connect.md#1-create-an-app-token).

- **[Aonsoku](https://github.com/victoralvesf/aonsoku):** clean and simple, a good
  first choice.
- **[Feishin](https://github.com/jeffvli/feishin):** more features and settings.

The music service has to be [installed](install.md) first.

## With opencloud-compose

Point a domain such as `music.example.com` to your server, then run this in your
opencloud-compose folder.

Aonsoku:

```bash
curl -fsSL --create-dirs -o "custom/#1.yml" \
  "https://raw.githubusercontent.com/dschmidt/opencloud-music/main/deployments/opencloud-compose/{music-frontend-aonsoku,traefik/aonsoku}.yml"
```

Feishin:

```bash
curl -fsSL --create-dirs -o "custom/#1.yml" \
  "https://raw.githubusercontent.com/dschmidt/opencloud-music/main/deployments/opencloud-compose/{music-frontend-feishin,traefik/feishin}.yml"
```

Append both files to `COMPOSE_FILE` in your `.env`, and set the domain, for Feishin
as `FEISHIN_DOMAIN`:

```bash
AONSOKU_DOMAIN=music.example.com
```

Run `docker compose up -d`, open `https://music.example.com` and press play.

### Behind your own reverse proxy

Another Traefik included. Aonsoku without the Traefik file:

```bash
curl -fsSL --create-dirs -o custom/music-frontend-aonsoku.yml \
  "https://raw.githubusercontent.com/dschmidt/opencloud-music/main/deployments/opencloud-compose/music-frontend-aonsoku.yml"
```

Feishin:

```bash
curl -fsSL --create-dirs -o custom/music-frontend-feishin.yml \
  "https://raw.githubusercontent.com/dschmidt/opencloud-music/main/deployments/opencloud-compose/music-frontend-feishin.yml"
```

Append the file to `COMPOSE_FILE` and send your domain to port 8080 of the `aonsoku`
service, or to port 9180 of the `feishin` service. Traefik needs that port as a label
(`traefik.http.services.aonsoku.loadbalancer.server.port`), because both images
expose a second one.

## With plain Docker

This works on any machine, also next to the
[standalone](alternative-setups.md#standalone) service.

Aonsoku, on `http://<your-machine>:8080`:

```bash
docker run -d --name aonsoku --restart unless-stopped \
  -p 8080:8080 \
  -e SERVER_URL=https://cloud.example.com \
  -e HIDE_SERVER=true \
  -e APP_AUTH_TYPE=password \
  ghcr.io/victoralvesf/aonsoku:0.15.0
```

Feishin, on `http://<your-machine>:9180`:

```bash
docker run -d --name feishin --restart unless-stopped \
  -p 9180:9180 \
  -e SERVER_NAME="OpenCloud Music" \
  -e SERVER_TYPE=subsonic \
  -e SERVER_URL=https://cloud.example.com \
  -e SERVER_LOCK=true \
  -e LEGACY_AUTHENTICATION=true \
  -e ANALYTICS_DISABLED=true \
  ghcr.io/jeffvli/feishin:1.17.0
```

`SERVER_URL` is the address you would enter in any other player. Your browser
calls it directly, so use one that your browser can reach, and not `localhost`
unless you listen on the same machine. If you serve the player over HTTPS,
`SERVER_URL` has to be HTTPS too.
