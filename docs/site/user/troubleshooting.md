---
sidebar_position: 2
slug: /troubleshooting
title: Troubleshooting
---

# Troubleshooting

Start by opening `https://cloud.example.com/rest/ping?f=json` in your browser,
with your own address.

- **You see `"status":"ok"`:** the service is running and reachable.
- **You see OpenCloud or a web page:** the request does not reach the music
  service. Only an admin can change that, see
  [Server troubleshooting](../configuration/server-troubleshooting.md).

## The player can't sign in

- The password is the app token, not your OpenCloud password. It consists of
  several words, and the spaces belong to it.
- App tokens can expire. Create a new one if it worked before.
- **Error 42** means that the player uses Subsonic's old token login. Switch it to
  plain password login in the server settings of your player.

## The library is empty or incomplete

Only files with an artist in their tags are part of the library, and only those
with an album too show up under artists and albums.

If your files have both, the server may not have read them yet. An admin can
[index them again](../configuration/server-troubleshooting.md#files-are-missing-in-the-library).

## The player rejects the certificate

Some players, Substreamer in particular, don't accept self-signed certificates.
The server needs a trusted one, for example from Let's Encrypt.
