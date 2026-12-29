#!/bin/sh
# Tests the AppImage through tauri-driver on a virtual screen, in the image of this folder or on the CI runner.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
APPIMAGE=${APPIMAGE:-$(find "$root/app/src-tauri/target/linux/release/bundle/appimage" -maxdepth 1 -name '*.AppImage' | head -1)}
APP_NAVIDROME_URL=${APP_NAVIDROME_URL:-http://$(getent hosts navidrome | cut -d' ' -f1):4533}
export APPIMAGE APP_NAVIDROME_URL APPIMAGE_EXTRACT_AND_RUN=1

Xvfb :99 -screen 0 1280x800x24 >/dev/null 2>&1 &
export DISPLAY=:99
pulseaudio --start --exit-idle-time=-1 2>/dev/null || true
tauri-driver --port 4444 >"${TAURI_DRIVER_LOG:-/tmp/tauri-driver.log}" 2>&1 &
timeout 30 sh -c 'until curl -fs http://127.0.0.1:4444/status >/dev/null; do sleep 0.5; done'

# a Cast device that plays nothing, for the app to find and play on
(cd "$root/backend" && go build -o /tmp/fakecast ./internal/tools/fakecast)
/tmp/fakecast -addr 127.0.0.1:8009 -http 127.0.0.1:8010 >/dev/null &
export APP_CAST_DEVICE=127.0.0.1:8009 APP_CAST_STATUS=http://127.0.0.1:8010
timeout 30 sh -c 'until curl -fs "$APP_CAST_STATUS" >/dev/null; do sleep 0.5; done'

cd "$root/tests/e2e"
if [ -n "${E2E_WORKDIR:-}" ]; then
  mkdir -p "$E2E_WORKDIR" && cp package.json pnpm-lock.yaml pnpm-workspace.yaml ./*.ts "$E2E_WORKDIR"
  cd "$E2E_WORKDIR" && pnpm install --frozen-lockfile >/dev/null
fi
pnpm exec playwright test --config playwright.app.config.ts linux --output "$root/tests/e2e/test-results"
