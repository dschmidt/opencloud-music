# AGENTS.md

Instructions for agents working on this repo.

## Architecture

opencloud-music is an OpenSubsonic-compatible façade over OpenCloud. It is stateless: no database, no token exchange, no CS3 gateway. Every request is translated on the fly, and the caller's credentials are forwarded verbatim to OpenCloud, which does all the authorization.

| Subsonic | OpenCloud |
|---|---|
| Browsing, lists, `search3` | `POST /graph/v1beta1/search/query` (KQL + aggregations) |
| `tokenInfo`, `getUser` | `GET /graph/v1.0/me` |
| `stream`, `download` | WebDAV GET on `/dav/spaces/<song ID>` |
| `getCoverArt` | Preview of the song, or of one representative track for `ar-…` / `al-…` IDs |

- **Credentials**: HTTP Basic or `u`+`p` carry an app token (native clients), Bearer carries an OIDC token (web UI extension). Legacy `t`+`s` auth gets error 42, because verifying the hash needs the plaintext app token.
- **User-level APIs only**: every call to OpenCloud has to work with a regular account. People run the service standalone against an OpenCloud they don't administer.
- **Errors** always go out as a Subsonic envelope, unknown endpoints included: clients parse every response and choke on plain text.
- **Unsupported features** (playlists, stars, scrobbling, …) answer with empty or ok envelopes from `handlers_stubs.go` and persist nothing.
- **Songs** are the audio files with an artist (`withArtist` in `library.go`): a cloud also holds recordings and other audio that is no music. Lists by artist ask without the condition: they drop the rest anyway, and it takes time.
- **`internal/opensubsonic`** holds what the API specifies (generated types, envelope, error codes), **`internal/server`** our implementation. They are separate, because the auth middleware writes Subsonic errors too.
- **Routing**: whatever sits in front of OpenCloud sends `/rest/` (players) and `/api/music/` (web extension) to the service. Players get `/rest/` at the domain root because many of them drop a base path. `deployments/opencloud-compose/traefik/music.yml` does this with Traefik labels, which keeps OpenCloud's single `proxy.yaml` untouched.

## Backend dev workflow

- The Go service lives under `backend/` (self-contained `go.mod`), the Vue 3 extension under `frontend/`. The root `Makefile` delegates to `backend/Makefile` via `backend-*` targets; you can also run `make -C backend …` directly.
- Subsonic server stubs (`backend/internal/opensubsonic/generated.go`) are generated from a pinned OpenSubsonic OpenAPI commit and **not committed**. Run `make backend-generate` after checkout or whenever the pin in `backend/internal/opensubsonic/gen.go` is bumped.
- `backend/Makefile` targets (`build`, `test`, `lint`) all depend on `generate`, so you normally don't invoke `generate` directly.
- `backend/internal/opensubsonic/oapi-codegen.yaml` lists the supported endpoints. Add a new one there first, then implement its method.
- Handlers implement the generated `ServerInterface`. Route wiring lives in `backend/internal/server/router.go`.
- `internal/opencloud/` is the only code that talks to OpenCloud: search, `/me` and single files over the Graph API, file contents and covers over WebDAV.
- `internal/server/library.go` gets artists and albums with one nested aggregation (artist, album, `sum(duration)`), so that a library of any size needs one request.
- `internal/debug/` starts the debug server of every OpenCloud service (`/healthz`, `/readyz`, `/metrics`, pprof) on `MUSIC_DEBUG_ADDR`. The `health` command asks it.

## Local stack

`make docker-up` builds the image and starts it with OpenCloud, Tika, Traefik, Aonsoku and Feishin. `.env` adds the unchanged modules from `deployments/opencloud-compose` to `docker-compose.yml` through `COMPOSE_FILE`.

- OpenCloud: `https://cloud.localhost:9500`, login `admin` / `admin`. Players: `https://aonsoku.localhost:9500` and `https://feishin.localhost:9500`, they need an app token.
- App token: `docker compose exec opencloud opencloud auth-app create --user-name=admin --expiration=24h`
- `docker compose down -v` removes the stack and its data.
- `STACK=next` (`make docker-up STACK=next`, `make e2e STACK=next`) runs the daily build of OpenCloud instead of its last release, with an OpenCloud Web from source: `docker-compose.next.yml` mounts it into the container, `dev/build-web.sh` builds the commit it names into `.cache/web/dist`. The daily build still ships the last release of Web, so only this stack has what the next release of Web brings. Change the commit in the script to test the branches our changes to Web sit on.

## E2E tests

`tests/e2e/` holds Playwright tests that run against the local stack: `make e2e-install` once, then `make e2e`. They upload the songs in `tests/e2e/fixtures/` and check the API, the web extension, and that both players sign in and play. In CI they run against the freshly built image, and `latest` is only pushed when they pass.

They run on both stacks. Tests of what an OpenCloud Web of the last release shows are tagged `@legacy`: the stable stack runs only those, the stack `next` all others. `make e2e` picks them by `STACK`.

The app needs what OpenCloud Web brought after its release 9.0.0. `index.ts` looks for the progress bar extension point (`progressBar.ts`): without it the app is the connect page alone, with a note that it needs OpenCloud 9.4. It goes by the feature, not the version: Web from `main` calls itself 9.0.0 until its next release.

## opencloud-compose module

`deployments/opencloud-compose/music.yml` is the recommended installation. Users download it from `main` into `custom/`, so a merged change reaches new installs immediately: keep existing variables and defaults working.

`music-frontend-<player>.yml` each add an optional web player, configured for app token sign-in.

Traefik labels go into `traefik/`, in a file named after the service, as in opencloud-compose. The modules publish no ports.

`music-web-install` copies the web extension into OpenCloud's apps folder on every `up`. The entrypoint has a hashed name and OpenCloud reads the manifests only on startup, so a new image has to restart OpenCloud (`restart: true`), otherwise the app points to a deleted file.

Test changes against a fresh clone of opencloud-compose inside `docker:dind`. Every Traefik on a Docker daemon reads the labels of all its containers, so a test stack on the host daemon breaks the routing of other running stacks.

## Frontend dev workflow

To see the extension in OpenCloud, run `pnpm serve` in `frontend/` and open `https://host.docker.internal:9201`. That is the [opencloud-eu/web](https://github.com/opencloud-eu/web) vite dev server, which uses the OpenCloud instance on 9200. The user usually has both running already: attach to them.

While `pnpm serve` runs, the extension-sdk keeps the extension registered with the web dev server. The stack needs no build, mount or restart, open pages reload by themselves, and a registered extension replaces an installed one with the same ID. It disappears about 15 seconds after the dev server stops. `https://host.docker.internal:9201/config.json` lists it under `external_apps`.

Every extension defaults to port 9210. If another one already uses it, set a free `server.port` in `vite.config.ts`: the SDK derives `server.origin` from that value, so `--port` alone leaves the origin on 9210.

For a quick visual test, put a throwaway extension with its own name and port into `.cache/` (gitignored), symlink `frontend/node_modules` into it and start `vite` there.

- **Do not run `pnpm build` (or `make frontend-build`) during development.** It is only for CI and the Docker image.
- The bundled frontend dist mounted into OpenCloud is only for production/CI.
- **After every change to how the connect page looks, run `make screenshot`** against the stack from `make docker-up` and commit `docs/site/screenshot.png`, the picture in the README.
- The frontend is a placeholder — one `/music` view showing connection hints. End users configure Subsonic clients directly; the web UI isn't the product surface here.

## Releases

On every merge to `main`, [ready-release-go](https://github.com/woodpecker-ci/plugin-ready-release-go) updates a release pull request from `next-release/main`, as in OpenCloud. Its changelog lists the titles of the merged pull requests by their `Type:*` label (`release-config.ts`). Merging it releases: the tag and the GitHub release are created, and CI publishes the image, for example as `1.0.0`, and moves `latest` to it. Every merge to `main` publishes the image `main`.

The compose modules come from `main` but run the image `latest`, so they have to keep working with the last release.

## Where documentation goes

- `README.md`: the pitch and a quick start, short enough to skim.
- `docs/site/`: published docs, split by reader. `install.md` and `configuration/` (shown as "Advanced", next to the generated pages) are for admins, `connect.md` is for listeners who never see the server. Update `api-support.md` when an endpoint changes status. The configuration reference is generated from the Go config structs. `make docs` builds the site.
- `AGENTS.md`: architecture, internals and dev workflow.

## Tool usage

- Use `pnpm` (not `npx`, not `npm`) to invoke frontend tools.
- Prefer the Makefile targets over raw `pnpm` / `go` commands when possible.
- Formatting: `make format` runs gofmt; `make frontend-format` runs prettier.

## Env var conventions

- Service-specific vars use the bare service name uppercase: `MUSIC_HTTP_ADDR`, `MUSIC_LOG_LEVEL`. This matches every other OpenCloud service (`STORAGE_USERS_*`, `ACTIVITYLOG_*`, `SSE_*`, …).
- Cross-service shared vars use `OC_`: `OC_URL`, `OC_INSECURE`, `OC_LOG_LEVEL`.
- Never introduce an `OC_MUSIC_*` prefix — no other OpenCloud service does that.

## Commits

- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`).
- No co-author attribution.
- Semantic branch names (`feat/…`, `fix/…`, `docs/…`, `chore/…`).
- Main branch is protected — all changes go through PRs. The `All Checks Passed` gate must be green before merge.
- A PR that changes `README.md` links the rendered file of its branch in the description: `https://github.com/dschmidt/opencloud-music/blob/<branch>/README.md`.

## Issues

Issues live on GitHub, use `gh`. Labels are the ones of [opencloud-eu/opencloud](https://github.com/opencloud-eu/opencloud/labels): `Type:Bug`, `Type:Enhancement`, `Type:Documentation`, …
