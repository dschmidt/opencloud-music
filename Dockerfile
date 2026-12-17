FROM golang:1.27-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS builder

WORKDIR /src
COPY backend/go.mod backend/go.sum ./backend/
WORKDIR /src/backend
RUN go mod download
COPY backend/ .

# The Subsonic server stubs are generated from the pinned OpenSubsonic OpenAPI
# spec and are NOT committed. They must be generated on the host (via `make
# generate`) or downloaded as a CI artifact before running docker build.
RUN test -f internal/subsonic/model/generated.go || { \
  echo "ERROR: internal/subsonic/model/generated.go is missing."; \
  echo "Run 'make generate' on the host before docker build."; \
  exit 1; }

RUN CGO_ENABLED=0 go build -o /opencloud-music ./cmd/music

FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
COPY --from=builder /opencloud-music /usr/local/bin/opencloud-music
COPY frontend/dist/ /web/apps/music/
EXPOSE 9111
ENTRYPOINT ["opencloud-music", "server"]
