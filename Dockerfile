FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
ARG TARGETARCH
# Built before the image, see "make docker-up". CI artifacts lose the executable bit.
COPY --chmod=755 backend/bin/linux-$TARGETARCH/opencloud-music /usr/local/bin/opencloud-music
COPY frontend/dist/ /web/apps/music/
EXPOSE 9111
ENTRYPOINT ["opencloud-music", "server"]
