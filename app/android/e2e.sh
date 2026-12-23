#!/bin/sh
# The emulator of the AVD "music": `e2e.sh boot` starts it, `e2e.sh test` installs the APK and tests it, as often as wanted.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
apk=${APK:-$root/app/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk}

booted() {
  timeout 300 adb wait-for-device
  timeout 300 sh -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]; do sleep 1; done'
}

boot() {
  emulator -avd music -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >"${EMULATOR_LOG:-/tmp/emulator.log}" 2>&1 &
  booted
  for animation in window_animation_scale transition_animation_scale animator_duration_scale; do
    adb shell settings put global "$animation" 0
  done
}

run() {
  booted
  adb install -r "$apk" >/dev/null
  url=${ANDROID_NAVIDROME_URL:-http://$(getent hosts navidrome | cut -d' ' -f1):4533}
  cd "$root/tests/e2e"
  if [ -n "${E2E_WORKDIR:-}" ]; then
    mkdir -p "$E2E_WORKDIR" && cp package.json pnpm-lock.yaml pnpm-workspace.yaml ./*.ts "$E2E_WORKDIR"
    cd "$E2E_WORKDIR" && pnpm install --frozen-lockfile >/dev/null
  fi
  ANDROID_NAVIDROME_URL=$url pnpm exec playwright test --config playwright.android.config.ts --output "$root/tests/e2e/test-results"
}

case ${1:-} in
  boot) boot ;;
  test) run ;;
  *) echo "usage: $0 boot|test" >&2 && exit 2 ;;
esac
