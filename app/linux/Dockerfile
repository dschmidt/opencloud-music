# Builds the AppImage on the Ubuntu of the CI and tests it through tauri-driver on a virtual screen.
# Everything comes from its makers: Go and Node from their official images, Rust from rustup,
# tauri-driver from crates.io, WebKit and GStreamer from Ubuntu.
#   docker build -t opencloud-music-linux app/linux
FROM golang:1.27.3-bookworm@sha256:dc0963f32053e4bc451d24d87e3892d42d01021b61f093e98eb95c0352bb84b0 AS go
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS node
FROM rust:1-bookworm@sha256:ee8a3230f0354f37138a93947f3e75893448215e160623e125340aa2da114b1d AS driver
RUN cargo install tauri-driver --version 2.2.0 --locked

FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git file build-essential pkg-config \
    libwebkit2gtk-4.1-dev libxdo-dev libssl-dev librsvg2-dev patchelf \
    libgstreamer1.0-dev gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad \
    webkit2gtk-driver xvfb xauth pulseaudio \
 && rm -rf /var/lib/apt/lists/*

COPY --from=go /usr/local/go /usr/local/go
COPY --from=node /usr/local /usr/local
COPY --from=driver /usr/local/cargo/bin/tauri-driver /usr/local/bin/tauri-driver
ENV PATH=/usr/local/go/bin:/root/.cargo/bin:$PATH

ARG RUSTUP_SHA256=dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13
RUN curl -fsSL -o /tmp/rustup-init https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init \
 && echo "$RUSTUP_SHA256  /tmp/rustup-init" | sha256sum -c - \
 && chmod +x /tmp/rustup-init \
 && /tmp/rustup-init -y --profile minimal \
 && rm /tmp/rustup-init

RUN npm install -g pnpm@12.30.1

WORKDIR /src
