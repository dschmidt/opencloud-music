---
sidebar_position: 1
slug: /api-support
title: API support
---

# API support

Answers are XML, or JSON with `f=json`, as in the Subsonic specification.

## Working

| Area | Endpoints |
|---|---|
| Browsing by tags | `getArtists`, `getArtist`, `getAlbum`, `getSong`, `getGenres` |
| Browsing by folder | `getMusicFolders`, `getIndexes`, `getMusicDirectory` |
| Lists | `getAlbumList2`, `getRandomSongs`, `getSongsByGenre` |
| Search | `search3` |
| Internet radio | `getInternetRadioStations`, `createInternetRadioStation`, `updateInternetRadioStation`, `deleteInternetRadioStation` |
| Streaming | `stream` and `download`, with HTTP `Range` support for seeking |
| Cover art | `getCoverArt`, for JPEG covers embedded in the audio files and the pictures of radio stations |
| System | `ping`, `tokenInfo`, `getUser`, `getOpenSubsonicExtensions`, `getLicense` |

`getAlbumList2` supports the types `newest`, `recent`, `random`,
`alphabeticalByName`, `alphabeticalByArtist`, `byGenre` and `byYear`. The lists
`frequent`, `highest` and `starred` are always empty.

`getArtists`, `getAlbumList2`, `getRandomSongs`, `getSongsByGenre` and `search3`
take `musicFolderId`, and then only return what is in that music folder. Besides
the IDs of `getMusicFolders` it can be the ID of any folder in OpenCloud. The
specification has no such parameter for `getArtist` and `getAlbum`, so opening
an artist still shows the albums from all spaces.

Every endpoint also takes its parameters by POST (extension `formPost`), which
keeps the app token out of the URL.

## Browsing by folder

The music folders are the personal space and the project spaces of the user.
Received shares are not among them.

- Folders are listed even if there are no songs in them. Hidden folders are not.
- A file is only listed if it is an audio file with an artist, as everywhere
  else.
- A folder with many thousands of files can answer with an error, because
  OpenCloud limits the size of a listing to 10 MB. Raise
  `OC_GRPC_MAX_RECEIVED_MESSAGE_SIZE` in OpenCloud to open it anyway.

## Roles

`getUser` sets `adminRole` for users with the admin role of OpenCloud. If yours
has custom roles, put the ID of the right one into `MUSIC_ADMIN_ROLE_ID`. Players
go by it to show or hide functions, what users may do is up to OpenCloud.

## Internet radio

Every user has their own stations. They are in the personal space, in the
[JSPF](https://www.xspf.org/jspf) file `/.apps/music/radio/stations.jspf`. So
everyone may change them, where the specification leaves that to admins.

OpenSubsonic returns the cover of a station, but has no way to set it. So
`createInternetRadioStation` and `updateInternetRadioStation` take one more
parameter, `coverArt`. This is an extension of our own, not part of
OpenSubsonic. `getOpenSubsonicExtensions` lists it as `opencloudRadioCoverArt`.

| `coverArt` | Effect |
|---|---|
| ID of a file in OpenCloud | Sets this picture as the cover |
| Empty | Removes the cover |
| Missing | Keeps the cover |

Anything else is an error.

`getOpenSubsonicExtensions` also lists `opencloudServer`. It tells a player that
IDs of songs and covers are IDs of files in OpenCloud, and that the stations are
in the file above. The web player goes by it to follow changes of that file.

Players connect to the stream themselves. [Internet radio](user/radio.md) tells
what that means for listeners.

## Differences from the specification

- **The ID of a music folder is a string.** It is the ID of the space, where the
  specification has an integer. Players that insist on a number cannot offer a
  choice of music folders. We
  [proposed a string](https://github.com/opensubsonic/opensubsonic.github.io/discussions/322)
  for the specification.
- **`getIndexes` without `musicFolderId` lists the spaces**, not the folders in
  all of them. `getMusicDirectory` takes the ID of a space like that of a folder,
  so players get one more level. The music folder ID `1`, which stood for all
  spaces in former versions, does the same.
- **`getIndexes` ignores `ifModifiedSince`** and always answers with the full
  list.

## Stubbed

These answer with an empty or successful response so that players keep working,
but nothing is stored:

- `star`, `unstar`, `setRating` and `scrobble`
- `getPlaylists` (creating, updating and deleting playlists is not implemented)
- now playing, podcasts, jukebox, bookmarks and chat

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
