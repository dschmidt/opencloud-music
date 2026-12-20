#!/bin/sh
# Builds OpenCloud Web once per ref: its packages into .cache/web/packages, which the frontend
# builds against, and the web app into .cache/web/dist, which the stack "next" runs.
set -eu

repo=https://github.com/opencloud-eu/web.git
# music/web-player-base: main with opencloud-eu/web#4894, #4895, #4896 and #4897
ref=01fa747ad8370cac7a10cb832b516905f60739ef

cache="$(cd "$(dirname "$0")/.." && pwd)/.cache/web"
if [ "$(cat "$cache/dist.ref" 2>/dev/null)" = "$ref" ]; then
  exit 0
fi

rm -rf "$cache"
git init -q "$cache/src"
git -C "$cache/src" fetch -q --depth 1 "$repo" "$ref"
git -C "$cache/src" checkout -q FETCH_HEAD
(cd "$cache/src" && pnpm install --frozen-lockfile && pnpm build)
mv "$cache/src/dist" "$cache/dist"

mkdir "$cache/packages"
for package in design-system web-client web-pkg; do
  (cd "$cache/src/packages/$package" && pnpm build && pnpm pack --out "$cache/packages/$package.tgz")
done

rm -rf "$cache/src"
echo "$ref" >"$cache/dist.ref"
