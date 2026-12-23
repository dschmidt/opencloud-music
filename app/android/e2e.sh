#!/bin/sh
# The emulator of the AVD "music": `e2e.sh boot` starts it, `e2e.sh test` installs the APK and tests it, as often as wanted.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
apk=${APK:-$root/app/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk}

log=${EMULATOR_LOG:-/tmp/emulator.log}

# waits for the boot to complete, and gives up at once when the emulator with the PID $1 is gone
booted() {
  timeout 300 sh -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]; do
    [ -z "$1" ] || kill -0 "$1" 2>/dev/null || exit 1
    sleep 1
  done' booted "${1:-}" || { tail -20 "$log" >&2; exit 1; }
}

boot() {
  emulator -avd music -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >"$log" 2>&1 &
  booted $!
  for animation in window_animation_scale transition_animation_scale animator_duration_scale; do
    adb shell settings put global "$animation" 0
  done
}

run() {
  booted
  # every build in the image of android/ signs with a debug key of its own
  adb install -r "$apk" >/dev/null 2>&1 || { adb uninstall io.github.dschmidt.opencloud_music >/dev/null; adb install "$apk" >/dev/null; }
  url=${ANDROID_NAVIDROME_URL:-http://$(getent hosts navidrome | cut -d' ' -f1):4533}
  cd "$root/tests/e2e"
  if [ -n "${E2E_WORKDIR:-}" ]; then
    mkdir -p "$E2E_WORKDIR" && cp package.json pnpm-lock.yaml pnpm-workspace.yaml ./*.ts "$E2E_WORKDIR"
    cd "$E2E_WORKDIR" && pnpm install --frozen-lockfile >/dev/null
  fi
  ANDROID_NAVIDROME_URL=$url pnpm exec playwright test --config playwright.app.config.ts android --output "$root/tests/e2e/test-results"
}

case ${1:-} in
  boot) boot ;;
  test) run ;;
  *) echo "usage: $0 boot|test" >&2 && exit 2 ;;
esac
