# Builds the Android app and runs it in an emulator. Everything comes from its makers: Java, Go
# and Node from their official images, the SDK from Google, Rust from rustup.
#   docker build -t opencloud-music-android app/android
#   docker run --rm -it --device /dev/kvm -v "$PWD:/src" opencloud-music-android
FROM golang:1.27.3-bookworm@sha256:dc0963f32053e4bc451d24d87e3892d42d01021b61f093e98eb95c0352bb84b0 AS go
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS node

FROM eclipse-temurin:21-jdk-noble@sha256:94b1944cddd1829ecf6adec6f7b0dd9eb8727320d91309cf053ee9429baf5630

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl unzip build-essential pkg-config \
    libpulse0 libgl1 libnss3 libxcomposite1 libxcursor1 libxdamage1 libxi6 libxtst6 libasound2t64 \
 && rm -rf /var/lib/apt/lists/*

COPY --from=go /usr/local/go /usr/local/go
COPY --from=node /usr/local /usr/local
ENV PATH=/usr/local/go/bin:/root/.cargo/bin:$PATH

ARG CMDLINE_TOOLS=commandlinetools-linux-17093898_latest.zip
ARG CMDLINE_TOOLS_SHA1=004febf4fc1c08a429c3a8bb9811ce5b48c69652
ENV ANDROID_HOME=/opt/android-sdk
RUN curl -fsSL -o /tmp/tools.zip https://dl.google.com/android/repository/$CMDLINE_TOOLS \
 && echo "$CMDLINE_TOOLS_SHA1  /tmp/tools.zip" | sha1sum -c - \
 && mkdir -p $ANDROID_HOME/cmdline-tools \
 && unzip -q /tmp/tools.zip -d $ANDROID_HOME/cmdline-tools \
 && mv $ANDROID_HOME/cmdline-tools/cmdline-tools $ANDROID_HOME/cmdline-tools/latest \
 && rm /tmp/tools.zip
ENV PATH=$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH

ARG NDK_VERSION=30.0.16248370
ARG SYSTEM_IMAGE="system-images;android-36.1;google_apis;x86_64"
RUN android --no-metrics sdk install platform-tools "platforms;android-36" "build-tools;37.0.0" \
    "ndk;$NDK_VERSION" emulator "$SYSTEM_IMAGE" \
 && echo no | avdmanager create avd --name music --package "$SYSTEM_IMAGE" --device pixel_7
ENV NDK_HOME=$ANDROID_HOME/ndk/$NDK_VERSION

ARG RUSTUP_SHA256=dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13
RUN curl -fsSL -o /tmp/rustup-init https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init \
 && echo "$RUSTUP_SHA256  /tmp/rustup-init" | sha256sum -c - \
 && chmod +x /tmp/rustup-init \
 && /tmp/rustup-init -y --profile minimal \
    --target aarch64-linux-android,armv7-linux-androideabi,i686-linux-android,x86_64-linux-android \
 && rm /tmp/rustup-init

RUN npm install -g pnpm@12.30.1

WORKDIR /src
