FROM --platform=$BUILDPLATFORM golang:1.27-alpine@sha256:5f45016684b61f62471a0fb44e9f5db16a4583df2cd2897c8e601123415c124d AS builder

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

ARG TARGETOS TARGETARCH
ARG VERSION=0.0.0-dev
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build \
  -ldflags "-X github.com/opencloud-eu/opencloud-music/pkg/version.String=$VERSION" \
  -o /opencloud-music ./cmd/music

FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
COPY --from=builder /opencloud-music /usr/local/bin/opencloud-music
COPY frontend/dist/ /web/apps/music/
EXPOSE 9111
ENTRYPOINT ["opencloud-music", "server"]
