#!/usr/bin/env bash
# Prints as Markdown what the checkout changes in the OpenSubsonic spec and in the
# code generated from it, compared with another commit. The full diffs end up in
# .cache/spec-diff.
#
# Usage: dev/spec-diff.sh <commit>
set -euo pipefail

DYFF_VERSION=v1.12.0
# GitHub takes comments of up to 65536 characters
MAX_BYTES=28000

BASE="${1:?usage: dev/spec-diff.sh <commit>}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
OUT="$PWD/.cache/spec-diff"
PKG=backend/internal/opensubsonic

rm -rf "$OUT"
mkdir -p "$OUT/base"
git archive "$BASE" backend | tar -x -C "$OUT/base"

(cd "$OUT/base/backend" && go generate ./internal/opensubsonic) >&2
(cd backend && go generate ./internal/opensubsonic) >&2

go run "github.com/homeport/dyff/cmd/dyff@$DYFF_VERSION" between --omit-header --output github \
  "$OUT/base/$PKG/.cache/openapi-bundled.json" "$PKG/.cache/openapi-bundled.json" |
  sed '/./,$!d' > "$OUT/spec.diff"

diff -u --label a/generated.go --label b/generated.go \
  "$OUT/base/$PKG/generated.go" "$PKG/generated.go" > "$OUT/generated.diff" || [ $? -eq 1 ]

rm -rf "$OUT/base"

section() {
  printf '### %s\n\n' "$1"
  if [ ! -s "$2" ]; then
    printf 'No changes.\n\n'
    return
  fi
  printf '~~~~~~diff\n'
  LC_ALL=C awk -v max="$MAX_BYTES" '{ size += length($0) + 1; if (size > max) exit; print }' "$2"
  printf '~~~~~~\n\n'
  if [ "$(wc -c < "$2")" -gt "$MAX_BYTES" ]; then
    printf 'Cut off, the full diff has %s lines.\n\n' "$(wc -l < "$2")"
  fi
}

section 'OpenSubsonic spec' "$OUT/spec.diff"
section 'Generated code (`generated.go`)' "$OUT/generated.diff"
