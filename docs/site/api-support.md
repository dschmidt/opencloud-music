---
sidebar_position: 3
title: API support
---

# API support

Answers are XML, or JSON with `f=json`, as in the Subsonic specification.

## Working

| Area | Endpoints |
|---|---|
| Browsing | `getMusicFolders`, `getArtists`, `getArtist`, `getAlbum`, `getSong`, `getGenres` |
| Lists | `getAlbumList2`, `getRandomSongs`, `getSongsByGenre` |
| Search | `search3` |
| Streaming | `stream` and `download`, with HTTP `Range` support for seeking |
| Cover art | `getCoverArt`, for JPEG covers embedded in the audio files |
| System | `ping`, `tokenInfo`, `getUser`, `getOpenSubsonicExtensions`, `getLicense` |

`getAlbumList2` supports the types `newest`, `recent`, `random`,
`alphabeticalByName`, `alphabeticalByArtist`, `byGenre` and `byYear`. The lists
`frequent`, `highest` and `starred` are always empty.

`getMusicFolders` lists one folder, which stands for everything the user can
see. `search3` takes more for `musicFolderId` than that list has: the ID of any
folder in OpenCloud, and then finds only the songs below it, with their artists
and albums. The other endpoints ignore `musicFolderId`.

Every endpoint also takes its parameters by POST (extension `formPost`), which
keeps the app token out of the URL.

## Stubbed

These answer with an empty or successful response so that players keep working,
but nothing is stored:

- `star`, `unstar`, `setRating` and `scrobble`
- `getPlaylists` (creating, updating and deleting playlists is not implemented)
- now playing, podcasts, internet radio, jukebox, bookmarks and chat

## Not implemented

- Transcoding: `stream` and `download` always serve the original file
- Shares, user management and password changes

## Authentication

| Credentials | Used by |
|---|---|
| `Authorization: Basic <base64(user:app-token)>` | Subsonic players |
| `?u=<user>&p=<app-token>` or `p=enc:<hex>`, also as a POST form | Subsonic players |
| `Authorization: Bearer <oidc-access-token>` | OpenCloud Web extension |

Subsonic's legacy token and salt login (`t` and `s`) is rejected with error 42.
The service would need the plaintext app token to verify the hash, and OpenCloud
never hands that out.
