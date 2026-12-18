---
sidebar_position: 1.25
title: Add a web player
---

# Add a web player

Want to listen right in the browser, without installing an app? Add one of these
players as a container. It already knows your server, so everyone just signs in with
their username and an [app token](connect.md#1-create-an-app-token).

- **[Aonsoku](https://github.com/victoralvesf/aonsoku):** clean and simple, a good
  first choice.
- **[Feishin](https://github.com/jeffvli/feishin):** more features and settings.

The music service has to be [installed](install.md) first.

## With opencloud-compose

Point a domain such as `music.example.com` to your server, then run this in your
opencloud-compose folder:

```bash
curl -fsSL --create-dirs -o "custom/#1.yml" \
  "https://raw.githubusercontent.com/dschmidt/opencloud-music/main/deployments/opencloud-compose/{music-frontend-aonsoku,traefik/aonsoku}.yml"
```

Append `custom/music-frontend-aonsoku.yml` and `custom/traefik/aonsoku.yml` to
`COMPOSE_FILE` in your `.env`, and set the domain:

```bash
AONSOKU_DOMAIN=music.example.com
```

Run `docker compose up -d`, open `https://music.example.com` and press play.

For Feishin, do the same with `feishin` instead of `aonsoku` and `FEISHIN_DOMAIN`.

## With plain Docker

This works on any machine, also next to the
[standalone](configuration/alternative-setups.md#standalone) service.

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
