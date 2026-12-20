#!/bin/sh
# Builds OpenCloud Web for the stack "next" into .cache/web/dist, once per ref.
set -eu

repo=https://github.com/opencloud-eu/web.git
ref=f248f149bc29f30d28e1de39652d16924a32a49c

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
rm -rf "$cache/src"
echo "$ref" >"$cache/dist.ref"
