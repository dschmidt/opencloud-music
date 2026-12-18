---
sidebar_position: 1.3
title: Troubleshooting
---

# Troubleshooting

Start by opening `https://cloud.example.com/rest/ping?f=json` in your browser,
with your own address.

- **You see `"status":"ok"`:** the service is running and reachable.
- **You see OpenCloud or a web page:** the request does not reach the music
  service. Check that `custom/music.yml` and `custom/traefik/music.yml` are in
  `COMPOSE_FILE`, or check the
  [routes in your reverse proxy](install.md#behind-your-own-reverse-proxy).

## The player can't sign in

- The password is the app token, not your OpenCloud password. It consists of
  several words, and the spaces belong to it.
- App tokens can expire. Create a new one if it worked before.
- **Error 42** means that the player uses Subsonic's old token login. Switch it to
  plain password login in the server settings of your player.

## The library is empty or incomplete

Artists and albums come from Tika. Check that it is enabled, and index your
existing files again:

```bash
docker compose exec opencloud opencloud search index --all-spaces --force-rescan
```

Only files with an artist in their tags are part of the library, and only those
with an album too show up under artists and albums.

## The player rejects the certificate

Some players, Substreamer in particular, don't accept self-signed certificates.
Use a trusted one, for example from Let's Encrypt.

## Looking deeper

The service logs every failed request to OpenCloud:

```bash
docker compose logs music
```

To test an app token without a player:

```bash
curl -u '<user>:<app-token>' 'https://cloud.example.com/rest/getArtists?f=json'
```
