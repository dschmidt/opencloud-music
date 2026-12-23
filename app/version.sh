#!/bin/sh
# Prints the version of the build as configuration for `tauri --config`.
set -eu
version=$("$(dirname "$0")/../dev/version.sh")
case $version in
  0.0.0-*) printf '{"version":"%s","bundle":{"android":{"versionCode":%s}}}\n' "$version" "${GITHUB_RUN_NUMBER:-1}" ;;
  *) printf '{"version":"%s"}\n' "$version" ;;
esac
