#!/bin/sh
# Builds OpenCloud Web for the stack "next" and the app into .cache/web/dist, once per ref, with the theme OpenCloud serves.
set -eu

repo=https://github.com/opencloud-eu/web.git
# music/web-player-base: main with opencloud-eu/web#4894, #4895, #4896 and #4897
ref=01fa747ad8370cac7a10cb832b516905f60739ef
theme_repo=https://github.com/opencloud-eu/opencloud.git
theme_ref=v9.3.0
theme=services/web/assets/themes

cache="$(cd "$(dirname "$0")/.." && pwd)/.cache/web"
if [ "$(cat "$cache/dist.ref" 2>/dev/null)" = "$ref $theme_ref" ]; then
  exit 0
fi

rm -rf "$cache"
git init -q "$cache/src"
git -C "$cache/src" fetch -q --depth 1 "$repo" "$ref"
git -C "$cache/src" checkout -q FETCH_HEAD
(cd "$cache/src" && pnpm install --frozen-lockfile && pnpm build)
mv "$cache/src/dist" "$cache/dist"
rm -rf "$cache/src"
git -c advice.detachedHead=false clone -q --depth 1 --filter=blob:none --sparse --branch "$theme_ref" "$theme_repo" "$cache/opencloud"
git -C "$cache/opencloud" sparse-checkout set "$theme"
mv "$cache/opencloud/$theme" "$cache/dist/themes"
rm -rf "$cache/opencloud"
echo "$ref $theme_ref" >"$cache/dist.ref"
