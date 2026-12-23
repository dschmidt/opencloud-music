---
sidebar_position: 0.4
slug: /server-troubleshooting
title: Server troubleshooting
---

# Server troubleshooting

For problems with a player, start with [Troubleshooting](../user/troubleshooting.md).

## Requests don't reach the service

`https://cloud.example.com/rest/ping?f=json` shows OpenCloud or a web page. Check
that `custom/music.yml` and `custom/traefik/music.yml` are in `COMPOSE_FILE`, or
check the
[routes in your reverse proxy](install.md#behind-your-own-reverse-proxy).

## Files are missing in the library

Artists and albums come from Tika. Check that it is enabled, and index your
existing files again:

```bash
docker compose exec opencloud opencloud search index --all-spaces --force-rescan
```

## No radio station plays in OpenCloud Web

Your reverse proxy may replace the `Content-Security-Policy` header. Check what
arrives:

```bash
curl -sI https://cloud.example.com/api/music/radio | grep -i content-security-policy
```

It has to contain `media-src https:`. If it doesn't, keep the proxy from changing
the header for this path.

## Looking deeper

The service logs every failed request to OpenCloud:

```bash
docker compose logs music
```

To test an app token without a player:

```bash
curl -u '<user>:<app-token>' 'https://cloud.example.com/rest/getArtists?f=json'
```
