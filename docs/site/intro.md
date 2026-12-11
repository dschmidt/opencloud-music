---
sidebar_position: 1
slug: /
title: Overview
---

# opencloud-music service reference

:::info[Requires OpenCloud 9.3.0 or newer]

opencloud-music relies on the Graph search endpoint with aggregations
(`POST /graph/v1beta1/search/query`), which first shipped in OpenCloud 9.3.0.

:::

opencloud-music is an [OpenSubsonic](https://opensubsonic.netlify.app/)-compatible
music server for [OpenCloud](https://opencloud.eu). It translates the Subsonic
API that native music clients speak (Symfonium, play:Sub, Feishin,
Substreamer, …) into OpenCloud Graph search + WebDAV calls — no separate
database, no duplicate index.

- **[Environment variables](configuration/environment-variables)** — every env var parsed by the service at startup.
- **[Example configuration](configuration/example-config)** — YAML config with all defaults.
- **[Deprecations](configuration/deprecations)** — renamed or removed env vars.

For feature status, installation, and operational docs see the
[GitHub repository](https://github.com/dschmidt/opencloud-music#readme).
