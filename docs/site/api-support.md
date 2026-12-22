---
sidebar_position: 3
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
| Playlists | `getPlaylists`, `getPlaylist`, `createPlaylist`, `updatePlaylist`, `deletePlaylist` |
| Streaming | `stream` and `download`, with HTTP `Range` support for seeking |
| Cover art | `getCoverArt`, for JPEG covers embedded in the audio files |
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

## Playlists

A playlist is a [JSPF](https://www.xspf.org/jspf) file in OpenCloud, the JSON
version of XSPF. Every such file in a space or a received share is a playlist.

- **New playlists** go to `/.apps/music/playlists` in the personal space, or to
  the folder in `MUSIC_PLAYLISTS_FOLDER`. With a `musicFolderId`,
  `createPlaylist` uses the space of that folder. This is our own extension,
  `playlistMusicFolder`.
- **The name** is the title in the file, so several playlists can have the same
  one. The file is named after it.
- **An entry holds the file ID of its song**, so it survives when the song is
  moved. It also holds title, artist, album and duration: an entry without a file
  stays in the list, but does not play. A song that is deleted and uploaded again
  is a new file.
- **Everyone who may change the file may edit the playlist.** The others get it
  with `readonly` and without an owner. `public` is ignored: share the file or
  use a project space instead.
- **M3U files** (`.m3u8` and `.m3u`) are playlists as well, with songs in the same
  space, but they are read only. Save one as a new playlist in your player to
  edit it. Playlists of HTTP live streams are left out.
- **A playlist has up to 10,000 songs**, and its file up to 5 MB. Larger files are
  left out.
- **Creating a playlist takes about a second**, because the answer waits until
  the search of OpenCloud knows the file. A playlist that was uploaded shows up
  with the same delay.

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
