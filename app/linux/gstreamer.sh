#!/bin/sh
# Runs a build of the AppImage with the GStreamer plugins WebKit needs to play music, and no others:
# the bundler of Tauri copies the plugins of GSTREAMER_PLUGINS_DIR and what they depend on.
set -eu
system=$(pkg-config --variable=pluginsdir gstreamer-1.0)
GSTREAMER_PLUGINS_DIR=$(mktemp -d)
for plugin in coreelements app playback typefindfunctions autodetect pulseaudio audioconvert audioresample volume \
  debugutilsbad audiofx subenc id3demux apetag audioparsers mpg123 flac ogg vorbis opus isomp4 faad wavparse; do
  cp "$system/libgst$plugin.so" "$GSTREAMER_PLUGINS_DIR"
done
export GSTREAMER_PLUGINS_DIR
exec "$@"
