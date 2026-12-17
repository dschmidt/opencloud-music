---
sidebar_position: 0
slug: /advanced/alternative-setups
title: Alternative setups
---

# Alternative setups

[Install](../install.md) covers opencloud-compose. For everything else, there are
two ways:

- **[Standalone](#standalone):** you have an account on an OpenCloud. The service
  runs on your own machine, and you don't need admin access to OpenCloud.
- **[Integrated by hand](#integrated-by-hand):** you run an OpenCloud without
  opencloud-compose, and want players to use its normal address.

## Standalone

The service only does what your own account is allowed to do, with the credentials
your player sends. So you can run it on any machine that reaches your OpenCloud,
such as a home server or a NAS (amd64 or arm64). Nothing has to be installed or
changed in OpenCloud.

### Check your OpenCloud

It has to meet two requirements, and you can check both yourself:

- **OpenCloud 9.3.0 or newer.** Open `https://cloud.example.com/status.php` and
  look at `productversion`.
- **Tika is enabled.** Upload an audio file with tags, select it in OpenCloud Web
  and open the sidebar. If there is an **Audio Info** panel, Tika is working.

If one of them is missing, only an admin of that OpenCloud can change it.

### Run the service

```bash
docker run -d --name opencloud-music --restart unless-stopped \
  -p 9111:9111 \
  -e OC_URL=https://cloud.example.com \
  ghcr.io/dschmidt/opencloud-music:latest
```

### Connect your player

Follow [Connect a player](../connect.md), but use the address of your own machine
as the server: `http://<your-machine>:9111`.

Others with an account on the same OpenCloud can use your service too, each with
their own username and app token.

:::warning[Use HTTPS outside your own network]

Your player sends the app token with every request. Put a reverse proxy with HTTPS
in front before you open the service to the internet.

:::

## Integrated by hand

You connect the same pieces that the opencloud-compose module sets up for you.
This needs admin access to the server.

### Run the service

Use the command from [Standalone](#run-the-service), but publish the port only
locally if your proxy runs on the same machine: `-p 127.0.0.1:9111:9111`.

### Enable Tika

OpenCloud's search service reads artist, album and genre through
[Apache Tika](https://tika.apache.org). Run Tika and point OpenCloud to it:

```bash
SEARCH_EXTRACTOR_TYPE=tika
SEARCH_EXTRACTOR_TIKA_TIKA_URL=http://<tika-host>:9998
```

Then index the files you already have:

```bash
opencloud search index --all-spaces --force-rescan
```

### Route requests to the service

In the reverse proxy in front of OpenCloud, send `/rest/` and `/api/music/` to
port 9111. The
[Caddy and nginx examples](../install.md#behind-your-own-reverse-proxy) work here
as well.

If there is no reverse proxy, let your players connect to the service directly, as
in [Standalone](#connect-your-player).

### Add the app to OpenCloud Web

This is optional, the app only shows whether the service is reachable. Copy it
from the container into OpenCloud's apps folder and restart OpenCloud:

```bash
docker cp opencloud-music:/web/apps/music <opencloud-data>/web/assets/apps/
```

## Settings

The ones you are most likely to need, for both ways (see
[Environment variables](/configuration/environment-variables) for the full list):

| Variable | Purpose | Default |
|---|---|---|
| `OC_URL` | Base URL of your OpenCloud. The service has to be able to reach it. | `https://host.docker.internal:9200` |
| `OC_INSECURE` | Skip TLS verification, for self-signed certificates. | `false` |
| `MUSIC_LOG_LEVEL` | `panic`, `fatal`, `error`, `warn`, `info`, `debug` or `trace`. | `info` |

## Health and metrics

A debug server tells whether the service is healthy. It listens on
`127.0.0.1:9268`, so only inside the container, unless you set `MUSIC_DEBUG_ADDR`.

| Path | Answer |
|---|---|
| `/healthz`, `/readyz` | `200` while the service answers requests |
| `/metrics` | Prometheus metrics of the Go runtime. With `MUSIC_DEBUG_TOKEN` set, they need the header `Authorization: Bearer <token>`. |

`opencloud-music health` asks `/healthz` and fails if the service is not healthy,
for example as a health check in Docker Compose:

```yaml
healthcheck:
  test: ["CMD", "opencloud-music", "health"]
```
