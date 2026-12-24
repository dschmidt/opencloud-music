#!/bin/sh
# Prints the version of the checked out commit: the one of its tag, otherwise the one of the
# last tag with the commits since then and the commit as build metadata, e.g. 1.1.0+dev.12.gabc1234.
set -eu
if described=$(git describe --tags --match 'v[0-9]*' 2>/dev/null); then
  echo "$described" | sed -E 's/^v//; s/-([0-9]+)-(g[0-9a-f]+)$/+dev.\1.\2/'
else
  echo "0.0.0+dev.g$(git rev-parse --short HEAD)"
fi
