# AGENTS.md

Instructions for agents working on this repo.

## Architecture

opencloud-music is an OpenSubsonic-compatible façade over OpenCloud. It is stateless: no database, no token exchange, no CS3 gateway. Every request is translated on the fly, and the caller's credentials are forwarded verbatim to OpenCloud, which does all the authorization.

| Subsonic | OpenCloud |
|---|---|
| Browsing, lists, `search3` | `POST /graph/v1beta1/search/query` (KQL + aggregations) |
| `getMusicFolders` | `GET /graph/v1.0/me/drives` |
| `getIndexes`, `getMusicDirectory` | `GET /graph/v1.0/drives/<space>/items/<folder>/children` |
| `tokenInfo`, `getUser` | `GET /graph/v1.0/me` |
| `stream`, `download` | WebDAV GET on `/dav/spaces/<song ID>` |
| Internet radio | JSPF file in the personal space, over WebDAV |
| `getCoverArt` | Preview of the song, or of one representative track for `ar-…` / `al-…` IDs |

- **Credentials**: HTTP Basic or `u`+`p` carry an app token (native clients), Bearer carries an OIDC token (web UI extension). Legacy `t`+`s` auth gets error 42, because verifying the hash needs the plaintext app token.
- **User-level APIs only**: every call to OpenCloud has to work with a regular account. People run the service standalone against an OpenCloud they don't administer.
- **Errors** always go out as a Subsonic envelope, unknown endpoints included: clients parse every response and choke on plain text. The one other answer is the page for radio stations (`serveRadioPage` in `router.go`).
- **Unsupported features** (playlists, stars, scrobbling, …) answer with empty or ok envelopes from `handlers_stubs.go` and persist nothing.
- **Songs** are the audio files with an artist (`withArtist` in `library.go`): a cloud also holds recordings and other audio that is no music. Lists by artist ask without the condition: they drop the rest anyway, and it takes time.
- **`internal/opensubsonic`** holds what the API specifies (generated types, envelope, error codes), **`internal/server`** our implementation. They are separate, because the auth middleware writes Subsonic errors too.
- **Routing**: whatever sits in front of OpenCloud sends `/rest/` (players) and `/api/music/` (web extension) to the service. Players get `/rest/` at the domain root because many of them drop a base path. `deployments/opencloud-compose/traefik/music.yml` does this with Traefik labels, which keeps OpenCloud's single `proxy.yaml` untouched.

## Branches and pull requests

- Branches, commits and pull request titles are semantic and name the component, if the change is about one: branch `feat/backend-folder-filter`, title `feat(backend): filter the lists by music folder`.
- Components are `backend` (the Go service), `web` (the web player and the extension) and `android`.
- Every pull request gets a `Type:` label, CI requires it, and the `Component:` label of its component.

## Backend dev workflow

- The Go service lives under `backend/` (self-contained `go.mod`), the Vue 3 extension under `frontend/`. The root `Makefile` delegates to `backend/Makefile` via `backend-*` targets; you can also run `make -C backend …` directly.
- Subsonic server stubs (`backend/internal/opensubsonic/generated.go`) are generated from a pinned OpenSubsonic OpenAPI commit and **not committed**. Run `make backend-generate` after checkout or whenever the pin in `backend/internal/opensubsonic/gen.go` is bumped.
- A pull request that changes the spec or how we generate from it gets a comment with what changes compared to its target branch, in the spec and in `generated.go`. Every push updates it. Locally: `dev/spec-diff.sh <commit>`.
- `backend/Makefile` targets (`build`, `test`, `lint`) all depend on `generate`, so you normally don't invoke `generate` directly.
- `backend/internal/opensubsonic/oapi-codegen.yaml` lists the supported endpoints. Add a new one there first, then implement its method.
- Handlers implement the generated `ServerInterface`. Route wiring lives in `backend/internal/server/router.go`.
- `backend/go.mod` pins `github.com/opencloud-eu/opencloud` to the commit of a release. Go cannot use the release tags, because the module path lacks the major version, and Renovate leaves the module alone. Raise it by hand: `go get github.com/opencloud-eu/opencloud@<commit of the release>`, then `go mod tidy`.
- `internal/opencloud/` is the only code that talks to OpenCloud: search, `/me` and single files over the Graph API, file contents and covers over WebDAV.
- `internal/jspf/` reads and writes [JSPF](https://www.xspf.org/jspf), the JSON version of XSPF, and keeps the fields it doesn't know. It knows nothing of OpenCloud.
- `internal/server/radio.go` keeps the radio stations of a user in `/.apps/music/radio/stations.jspf`. A write goes out with `If-Match` and is applied again when the file changed in the meantime. The cover is the `image` of the station: a WebDAV link of OpenCloud goes out as `coverArt` with its file ID, a foreign one that someone wrote into the file is only kept, because fetching it would make the service open any address.
- `internal/server/library.go` gets artists and albums with one nested aggregation (artist, album, `sum(duration)`), so that a library of any size needs one request.
- `internal/debug/` starts the debug server of every OpenCloud service (`/healthz`, `/readyz`, `/metrics`, pprof) on `MUSIC_DEBUG_ADDR`. The `health` command asks it.

## Local stack

`make docker-up` builds the image and starts it with OpenCloud, Tika, Traefik, Aonsoku and Feishin. `.env` adds the unchanged modules from `deployments/opencloud-compose` to `docker-compose.yml` through `COMPOSE_FILE`.

- OpenCloud: `https://cloud.localhost:9500`, login `admin` / `admin`. Players: `https://aonsoku.localhost:9500` and `https://feishin.localhost:9500`, they need an app token.
- App token: `docker compose exec opencloud opencloud auth-app create --user-name=admin --expiration=24h`
- `docker compose down -v` removes the stack and its data.
- `STACK=next` (`make docker-up STACK=next`, `make e2e STACK=next`) runs the daily build of OpenCloud instead of the oldest release we support, with an OpenCloud Web from source: `docker-compose.next.yml` mounts it into the container, `dev/build-web.sh` builds the commit it names into `.cache/web/dist`. The daily build still ships the last release of Web, so only this stack has what the next release of Web brings. The script names a commit of `music/web-player-base` in opencloud-eu/web: `main` with our open pull requests to Web merged. Merge a new one there and move the commit, and build that branch again on a newer `main` once a pull request is merged.

## E2E tests

`tests/e2e/` holds Playwright tests that run against the local stack: `make e2e-install` once, then `make e2e`. They upload the songs in `tests/e2e/fixtures/` and check the API, the web extension, and that both players sign in and play. In CI they run against the freshly built image, and `latest` is only pushed when they pass.

All of them run on both stacks, against the same build of the extension. The stable stack stays on the oldest OpenCloud we support, so Renovate only brings patch releases for `docker-compose.yml`. Raise the version by hand when we drop one.

The packages the frontend builds against are patched (see Frontend dev workflow), so it imports what came after the release 9.0.0 like anything else. At runtime it gets the Web of the installation, which can be older: OpenCloud 9.3 brings Web 9.0.0. `frontend/src/compat/` makes up for what is missing there, and is the only place that knows about it. It looks for each feature by itself and never for a version, because Web from `main` calls itself 9.0.0 until its next release:

- `OcTree`: the one of Web if it can select several nodes, else the copy in `compat/tree/`, which loads only then. The copy comes from `music/web-player-base` of opencloud-eu/web, with the `ext:` prefix on its classes and without the drop targets. Fix a bug in Web first and copy it over. It stays as close to Web as possible, so the rule about plain CSS for reduced motion does not apply to it.
- `OcDrop`: knows `show({ move: true })` ([opencloud-eu/web#4895](https://github.com/opencloud-eu/web/pull/4895)). An older Web closes an open drop on a click elsewhere, so there two of them open in turns. Import it where a drop moves, the others use the one of Web.
- `CustomComponentTarget`: shows a plain `oc-progress` on a Web without the extension point for the progress bar. `progressBar.css` gives it the pace of `updateInterval`, which an older `oc-progress` does not know.
- `provideNavScrollArea` and `navigation.css`: an older Web scrolls the whole navigation, which is 230 px wide. It gets the class of the scroll area and the width here.

The components are written for the new Web and only import the shim instead of the original, so removing one means changing an import. Keep it that way. The one exception is `provideNavScrollArea`, which `LibraryBrowser.vue` calls when it mounts, because an older Web creates its navigation anew again and again.

These are workarounds, [#118](https://github.com/dschmidt/opencloud-music/issues/118) lists when each of them goes. Once OpenCloud 9.3 is no longer supported, delete the folder and use the components of Web.

## opencloud-compose module

`deployments/opencloud-compose/music.yml` is the recommended installation. Users download it from `main` into `custom/`, so a merged change reaches new installs immediately: keep existing variables and defaults working.

`music-frontend-<player>.yml` each add an optional web player, configured for app token sign-in.

Traefik labels go into `traefik/`, in a file named after the service, as in opencloud-compose. The modules publish no ports.

`music-web-install` copies the web extension into OpenCloud's apps folder on every `up`. The entrypoint has a hashed name and OpenCloud reads the manifests only on startup, so a new image has to restart OpenCloud (`restart: true`), otherwise the app points to a deleted file.

Test changes against a fresh clone of opencloud-compose inside `docker:dind`. Every Traefik on a Docker daemon reads the labels of all its containers, so a test stack on the host daemon breaks the routing of other running stacks.

## Frontend dev workflow

The frontend builds against the last release of the OpenCloud Web packages on npm. What it needs from a newer Web is added to them in `frontend/patches/` (`pnpm patch`): types, and the names of new exports, because the build only allows imports the installed package has. The patches never reach the user, the installation brings its own Web at runtime. Behavior therefore doesn't belong into them, and nothing checks them against Web except the E2E tests on the stack `next`. Once a release of Web has all of it, raise the versions and delete the patches.

To see the extension in OpenCloud, run `pnpm serve` in `frontend/` and open `https://host.docker.internal:9201`. That is the [opencloud-eu/web](https://github.com/opencloud-eu/web) vite dev server, which uses the OpenCloud instance on 9200. The user usually has both running already: attach to them.

While `pnpm serve` runs, the extension-sdk keeps the extension registered with the web dev server. The stack needs no build, mount or restart, open pages reload by themselves, and a registered extension replaces an installed one with the same ID. It disappears about 15 seconds after the dev server stops. `https://host.docker.internal:9201/config.json` lists it under `external_apps`.

Every extension defaults to port 9210. If another one already uses it, set a free `server.port` in `vite.config.ts`: the SDK derives `server.origin` from that value, so `--port` alone leaves the origin on 9210.

For a quick visual test, put a throwaway extension with its own name and port into `.cache/` (gitignored), symlink `frontend/node_modules` into it and start `vite` there.

- **Do not run `pnpm build` (or `make frontend-build`) during development.** It is only for CI and the Docker image.
- The bundled frontend dist mounted into OpenCloud is only for production/CI.
- **After every change to how the connect page looks, run `make screenshot`** against the stack from `make docker-up` and commit `docs/site/screenshot.png`, the picture in the README. Any other screenshot calls `collapseSupportCard` of `tests/e2e/opencloud.ts` first, so that the donation card doesn't show.
- The web player takes up ideas of classic desktop players without copying one: the playlist is the main view (`components/playlist/CurrentPlaylist.vue`), the collection is browsed in the left navigation only. It gets no artist or album pages. `App.vue` holds the view of the route, the `SideBar` of web-pkg (track details) and the player bar. The side bar shows what is selected in the playlist (`components/playlist/playlistSelection.ts`, shared by the playlist, the side bar and the player bar). A click on the cover in the player bar selects the current entry and opens the side bar, which then says it shows the current track; a click while it does closes the side bar.
- The player talks OpenSubsonic only (`/api/music/rest`): it is meant to work with any OpenSubsonic server one day, as a standalone player. So its data never comes from Graph, WebDAV or OCS, and its own components show it, e.g. `components/TrackDetailsPanel.vue` instead of the audio panel of the Files app. What is specific to OpenCloud sits in three small modules: `library/useLibrary.ts` (the HTTP client that carries the token), `player/stationAudio.ts` (see below) and `player/streamUrl.ts`. The last one is the one exception: an audio element sends no token, so the URL of a song is a signed WebDAV URL. A standalone player builds a `stream` URL with its Subsonic credentials there. Keep standalone mode in mind with every change to the player: when a change adds something specific to OpenCloud, or you find something other OpenSubsonic servers do differently, add an item to [#100](https://github.com/dschmidt/opencloud-music/issues/100).
- The collection comes from the own Subsonic API: `library/subsonic.ts` makes the calls, `library/library.ts` keeps albums, tracks and cover URLs for the session. A cover needs the token, so `components/CoverImage.vue` fetches it and shows an object URL. A missing cover answers 200 with an error envelope, so the content type tells.
- The radio stations follow changes from elsewhere: `library/radioUpdates.ts` listens to the file events of OpenCloud Web, which name files by ID only. So it looks up the ID of `.apps/music/radio` once, and creates that folder when it is missing. It asks for the extension `opencloudServer` first, because another server keeps its stations elsewhere, and starts when the stations got loaded for the first time: `index.ts` connects it before anybody is signed in, and the events need a token. `components/browser/useStations.ts` then loads the stations again, or the picture of a station when its file changed. Our service passes the `Initiator-ID` of a request on to OpenCloud, by which a tab knows its own changes. The collection cannot do that, an event does not tell whether a file is music: it loads again when its tab gets opened again, what is expanded included.
- The left navigation has no nav items: `components/browser/LibraryBrowser.vue` fills it through `app.music.sidebar-nav.main`. The app asks for the widest navigation (`sidebarNav.defaultWidth` of its app info, [opencloud-eu/web#4896](https://github.com/opencloud-eu/web/pull/4896)), which keeps that width apart from the other apps; an older Web ignores it (see `compat/`). A vertical tab bar picks the browser (the collection and the radio stations so far, saved playlists come later). The collection stays mounted while another browser shows, so it keeps its scroll position, filter and expanded nodes. It scrolls by itself, so tabs and filter stay in place with a large collection. A click on the active tab collapses the browser to its tabs until the page gets reloaded (`isCollapsed`), and any tab opens it again, which loads what it shows again. The CSS in `LibraryBrowser.vue` narrows the navigation of Web for that and hides what is at its bottom, which has no room there. In the navigation of a small screen it stays open. In a browser a click selects, with Ctrl and Shift several nodes, a double click or Enter appends to the playlist, a drag puts the tracks where they get dropped, and a right click or the menu button of a node offers to replace the playlist, to add to it or to let the tracks play next. What happens to a selected node happens to all selected ones. The navigation of a small screen closes on every click on a button inside it, so the browser stops its clicks, as the donation card of Web does. A click on a link gets through: it leads to a page.
- Radio stations (`components/browser/RadioBrowser.vue`) play by themselves (`tuneIn` of `usePlayer.ts`) and never join the playlist: a playlist of Subsonic holds songs only, so they would get lost when it is saved. The playlist stays as it is meanwhile, nothing leads from a station to the next track, and playing a track ends the station. The radio tab marks the station that plays. For the player a station is a `Track` with a `station`, without a duration. The engine drops its connection with a pause and tunes in again after it. The form offers a cover only when the server has the extension `opencloudRadioCoverArt`, and `library/usePicturePicker.ts` opens the file picker of OpenCloud Web for it. `library/usePictureUpload.ts` puts a picture from the device into `/.apps/music/radio/covers`, under a random name and only when the station gets saved. A cover that is replaced stays there.
- The Content-Security-Policy of OpenCloud Web only allows media of its own origin. `player/radioPage.ts` therefore puts a hidden iframe with `/api/music/radio` into the page, an empty page of our service whose own policy allows media, requests and pictures from everywhere over `https`. Page and frame share their origin, so the player creates the audio element for stations in its document and uses its `fetch` directly. The browser asks the frame about what plays, so its media session gets connected as well. The web dev server on 9201 has another origin than the service and no policy: there the page itself does all that, so only the E2E tests cover the frame.
- The song of a station comes from the station, not from our service (`player/nowPlaying/`). Every service that knows them is one file in `providers/` that implements `NowPlayingProvider`: `matches` tells from the stream whether it may know the station, `follow` reports every change until its signal ends it. How a provider learns about a change is its own matter: Zeno.FM and AzuraCast send them (SSE, `followEvents.ts`), the others have to be asked, and `pollTrack.ts` does that for them, every 30 seconds, right after the end of a song, and every 15 seconds while none follows. `providers/index.ts` lists them, the best one first, and when one fails the next one takes over. There are the API of QuantumCast (the stream names its channel in the header `X-Audalaxy-Channelkey`), Zeno.FM, AzuraCast (`/listen/<station>/` in the address of the stream, asked when it sends nothing), the status page of Icecast, and the titles within the audio (ICY, `Icy-MetaData`), for which a second connection reads up to the first one. A browser only reads what the station allows other websites (CORS), so many stations have none. A new provider is one more file and its entry in the list. `useRadioTrack.ts` holds the song and falls back to the station when none follows. It also remembers the songs of every station until the page gets closed, and how long the station was to be heard: a pause keeps all of that. `components/PlayedTracks.vue` lists them in the details. The stream lags behind its song information by a different time for every station, and nothing in the browser tells how much, so we don't correct it. `components/RemotePicture.vue` loads the cover through the frame and paints it on a canvas.
- The collection tree loads albums and tracks when a node gets expanded. The tracks of an album with several discs get the number of their disc above them (`subdivider`, as wide as its text, below the initials of the artists, which span the level). A divider starts at the indentation of its level (`--oc-tree-item-indent`, [opencloud-eu/web#4897](https://github.com/opencloud-eu/web/pull/4897)). Its filter is `search3` alone, asked with a lowercased `word*`, because the search finds whole words only and a wildcard is case-sensitive. It collects the tracks page by page (`songOffset`) and the tree shows them below their artists and albums. `OcTree` keeps the nodes it loaded by node ID, so what was found gets a tree of its own (`key`).
- `player/usePlayer.ts` holds the playlist and follows a `PlaybackEngine` (`player/engine.ts`), which goes on with the next track by itself and reports its state, the volume included. The engine is cut for one that sits behind a bridge, a native player of an app or a cast device ([#112](https://github.com/dschmidt/opencloud-music/issues/112)): every command is asynchronous, the state comes when it changes and on request (`getState`, for a player that starts while music plays), the position is a snapshot with the time it was taken and how fast it passes, so `usePlayer` lets the time pass between two states (the audio engine sends one every 15 seconds while it plays, so the count stays on time), the state tells what the engine can (`capabilities`: seeking, the kind of volume), and an error tells why (`reason`). It also holds the queue: the entries that play next, in the order they got queued, before the playlist goes on. The menu of an entry queues it, and its row shows its number. The menu also marks one entry that playback stops after: the engine tells when it is through with an item (`onEnded`), and the player unloads it then, so a stopped player has no current track. An entry that leaves the playlist while it plays goes on to its end (`removedCurrent`), then follows what would have been next: the player remembers which entries were in front of it. Only replacing the playlist cuts it off. Holding the button for play and pause (`components/playerBar/TransportButtons.vue`) offers the ways to stop: now, after the track, after the queue. Letting the held button go on an entry picks it, once the pointer moved there: on a small screen the menu is a drawer that opens right beneath it. It repeats the playlist or the current track (`repeatMode`), whose row shows that. Shuffled, it plays in an order of its own (`shuffleOrder`) that gives every entry its turn once: what joins the playlist gets its turn among those that still wait, and an entry that gets started ahead of its turn takes it right away, so the skipped ones keep theirs. The player keeps the last volume that was to be heard in the local storage. `player/mediaSession.ts` tells the browser what plays and hands the media keys to the player. A track that cannot be played gets a message with the reason, and the console gets the error. `index.ts` connects `player/audioEngine.ts`: two audio elements, the idle one loads the next track shortly before the end. An audio element sends no token, so `player/streamUrl.ts` signs the WebDAV URL of the song. Such a URL expires after 20 minutes: when an old one fails, the engine gets a new one and goes on at the same position. Unit tests connect `tests/unit/fixtures/fakeEngine.ts`, which plays nothing and lets the time pass.
- The playlist (`components/playlist/CurrentPlaylist.vue`) is built from what OpenCloud Web has, look there first before building something: `oc-table` (sorting, selected rows, draggable rows), `ContextMenuQuickAction` and `ContextActionMenu` of web-pkg for the menu of an entry, `useKeyboardActions` for the keys. The menu of a right click is an `oc-drop` of its own at the pointer, like the one for the empty space in the Files app, because the one of `ContextMenuQuickAction` opens towards the table, as its button needs it. A second right click opens it at the new row (`show({ move: true })`, with `OcDrop` of `compat/`). The view has no header: the footer of the table sums the playlist up, as the list of the Files app does. A click on a column head sorts the playlist itself, because its order is the order of playback. A control in a row stops its click: when its handler changes what it renders, the browser updates the DOM before the row hears the click, and the row finds no control around the target any more. A unit test dispatches the click in one go and shows nothing of that. `components/playlist/useSelection.ts` holds the selection, and what happens to a selected entry happens to all selected ones. A click beside the entries clears it, and the side bar shows what plays then. A drag only carries a marker, `player/dragging.ts` keeps what is dragged: entries of the playlist, or something that loads tracks. `components/DragGhost.vue` is the picture at the pointer: the covers of the dragged albums and how many tracks they are. It follows the pointer by itself, because a browser takes the picture of a drag once, before a cover could load. A drag that has to load its tracks loads them when it starts. The table knows drops onto a row, a playlist takes them between two rows, so the view finds the gap and draws the line.
- Small screens: below 640 px OpenCloud Web shows an `oc-drop` as a drawer at the bottom, which covers what its menu is about, so every menu gets a `title`. Up to 960 px the left navigation sits behind the menu button of Web. The player bar and the playlist go by their own width, because the navigation and the side bar take theirs from the window: the bar moves the transport buttons into a second row, then folds the volume away behind a button that opens it upright, then drops the time, so what plays keeps its room (container queries in `PlayerBar.vue`). The fold-out is an `oc-drop` that stays a drop on a small screen (`enforce-drop-on-mobile`) and opens on top of its button: the mute button in it takes the place of that one, so there is one speaker. A drop that opens on a click needs the selector of its `toggle`. The playlist leaves album and year out (`ResizeObserver` in `CurrentPlaylist.vue`), because hidden cells keep their share of the table.
- Every extension brings its own Tailwind build with the same `ext:` names in the same layer, so a utility of an extension that loads later wins over a variant of ours that is only a media query (`ext:flex` over `ext:max-sm:hidden`, `ext:opacity-0` over `ext:pointer-coarse:opacity-100`). What depends on the width, the pointer or reduced motion is plain CSS in the `<style>` of its component, on a `music-…` class. [opencloud-eu/web#4884](https://github.com/opencloud-eu/web/issues/4884) tracks the cause. Lengths of a container query are pixels: there a `rem` is the 14 px of Web, while its spacing counts in pixels.
- Unit tests stub the components of OpenCloud Web, because the real ones need plugins that only `@opencloud-eu/web-test-helpers` brings. `tests/unit/fixtures/table.ts` stands in for the table and the menu, with the events and slots the playlist uses.
- A progress bar of OpenCloud Web only shows a progress, so `components/playerBar/SeekBar.vue` lays a slider over it for seeking and hands it the dragged position. While a track plays, the bar gets the position one interval ahead, because it takes one interval to move there: so it neither lags behind nor moves on when playback pauses. The player bar and the mini player share it. The volume is an `oc-range`.
- Playback goes on in the other apps of OpenCloud Web. `components/miniPlayer/MiniPlayer.vue` shows it there, through the extension point `app.runtime.snackbars`, where the upload box of Web sits, and collapses to the cover. It shares `NowPlaying.vue` and `TransportButtons.vue` of `components/playerBar/` with the player bar. `player/playerWindow.ts` opens a window that stays on top of all others (Document Picture-in-Picture, Chromium only). Such a window starts as an empty document, so the module copies the theme attributes and the stylesheets of Web into it, and the attributes again whenever they change (Web keeps the theme in them). While it is open, the mini player renders into it and leaves the snackbars: it is either the window or the snackbar.
- The bars of the logo move while something plays: in the watermark of the playlist (`components/playlist/LogoWatermark.vue`) and in the app switcher, where the `appMenuItem` extension of `index.ts` swaps `assets/icon.svg` for `assets/icon-playing.svg`.
- The search bar of OpenCloud Web finds artists, albums and tracks: `search/searchProvider.ts` is a search provider (extension point `app.search.provider`) that asks `search3`, `search/SearchHit.vue` shows a hit with buttons to play it, to let it play next and to add it to the playlist. Playing puts it behind the current track (`playNow`) and keeps the playlist, because a search is quick and the playlist took work. A click on the hit opens the Music app with the collection filtered by its name. Web hands a provider the query for its search of files (`name:"*text*" AND scope:…`), not what the user typed, so the provider reads the text back out of it (`getTypedText`), as the calculator of web-extensions does. The folder the user searches in comes the same way (`scope:<folder ID>`, `getFolderId`) and goes to `search3` as `musicFolderId`: our service takes the ID of any folder there, not only the one of `getMusicFolders`. [#108](https://github.com/dschmidt/opencloud-music/issues/108) is about a proper way upstream.
- The hints for connecting a player are at `/music/connect`. The e2e tests and `make screenshot` open that page.
- The donation card of OpenCloud Web lies on top of the browser, which runs on beneath it to the floor of the navigation. Web knows nothing of that: the `<style>` of `LibraryBrowser.vue` lifts the bottom of the navigation out of its flow (card and version line), lets clicks through a collapsed card, and hides the version line, except for a critical update. A collapsed browser hides the whole bottom, a critical update included. The browser measures that bottom and ends its list with as much room, so the room changes when the card expands. All of this goes by the classes and the structure of Web's navigation: when they change, it breaks, and we fix it then. The collection sits on a card with the border of Web's cards, which the active tab merges into; `ext:-mt-3` takes back the margin of Web's empty navigation.
- Every text of the extension goes through `$gettext`, or `$ngettext` with a number, with the English text as the message. Translate where a text is shown: a list with labels is a `computed`, and nothing keeps a translated text, so that all of it follows a change of the language. OpenCloud Web runs `setup` in `index.ts` before it loads the translations, so `$gettext` there only marks a text (the title of a route), or runs later, inside a function (the label of the app menu). Web merges the translations of all apps into one dictionary per language: the same message in another app shares its translation, and ours can change theirs. So a message that Web uses with another meaning gets other words: `Track` is the track number in the Files app, a search hit says `Song`.
- Take router and store helpers from web-pkg (`useRoute`, `useRouter`, `useSideBar`): the extension has `vue-router` and `pinia` only through it.

## Translations

`frontend/l10n/translations.json` holds the translations of the web extension and is the only file of them in git, as in OpenCloud Web. After adding or changing a text:

1. `make l10n-read` collects the texts from the code into `frontend/l10n/locale/<language>/app.po` and fills in the translations from `translations.json`. It needs the gettext tools (`msgmerge`).
2. Translate what is still empty in the `.po` files. A changed text can come with a guess from its old translation, marked `fuzzy`: correct it and remove the mark, otherwise step 3 leaves it out. German says "Sie", as OpenCloud Web does.
3. `make l10n-write` compiles the `.po` files into `translations.json`. Commit that file.

A text without a translation shows up in English.

For a new language, add it to `locales` in `frontend/gettext.config.js` first.

This is preliminary, until a translation service brings the translations ([#70](https://github.com/dschmidt/opencloud-music/issues/70)), as Transifex does for Web. Then step 2 and `frontend/gettext.restore.js`, which fills in the translations in step 1, go away.

In the unit tests `tests/unit/fixtures/gettext.ts` brings the real translations: set `gettext.current` to test another language.

## Releases

On every merge to `main`, [ready-release-go](https://github.com/woodpecker-ci/plugin-ready-release-go) updates a release pull request from `next-release/main`, as in OpenCloud. Its changelog lists the titles of the merged pull requests by their `Type:*` label (`release-config.ts`). Merging it releases: the tag and the GitHub release are created, and CI publishes the image, for example as `1.0.0`, and moves `latest` to it. Every merge to `main` publishes the image `main`.

The compose modules come from `main` but run the image `latest`, so they have to keep working with the last release.

## Where documentation goes

- `README.md`: the pitch and a quick start, short enough to skim.
- `docs/site/`: published docs, split by reader. `user/` ("User guide") is for listeners who never see the server, `configuration/` ("Admin guide") for whoever runs the service. The latter has that name because the docs action puts the generated pages there. The pages in both folders set a `slug`, so their address does not depend on the folder: the compose modules link to `/install` and `/web-player`. Update `api-support.md` when an endpoint changes status. The configuration reference is generated from the Go config structs. `make docs` builds the site.
- `AGENTS.md`: architecture, internals and dev workflow.

## Tool usage

- Use `pnpm` (not `npx`, not `npm`) to invoke frontend tools.
- Prefer the Makefile targets over raw `pnpm` / `go` commands when possible.
- Formatting: `make format` runs gofmt; `make frontend-format` runs prettier.

## Env var conventions

- Service-specific vars use the bare service name uppercase: `MUSIC_HTTP_ADDR`, `MUSIC_LOG_LEVEL`. This matches every other OpenCloud service (`STORAGE_USERS_*`, `ACTIVITYLOG_*`, `SSE_*`, …).
- Cross-service shared vars use `OC_`: `OC_URL`, `OC_INSECURE`, `OC_LOG_LEVEL`.
- Never introduce an `OC_MUSIC_*` prefix: no other OpenCloud service does that.

## Writing

Punctuate with commas, colons, parentheses or periods, never with an em dash (—). This holds for everything: code, comments, docs, commit messages, pull requests and issues.

## Commits

- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`).
- No co-author attribution.
- Semantic branch names (`feat/…`, `fix/…`, `docs/…`, `chore/…`).
- Main branch is protected: all changes go through PRs. The `All Checks Passed` gate must be green before merge.
- A PR that changes the UI shows at least one screenshot in its description, the one that shows best what the change does. A PR that changes what is already there shows it before and after.
- A PR that changes `README.md` links the rendered file of its branch in the description: `https://github.com/dschmidt/opencloud-music/blob/<branch>/README.md`.

## Issues

Issues live on GitHub, use `gh`. Labels are the ones of [opencloud-eu/opencloud](https://github.com/opencloud-eu/opencloud/labels): `Type:Bug`, `Type:Enhancement`, `Type:Documentation`, …
