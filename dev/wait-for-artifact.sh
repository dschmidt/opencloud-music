#!/bin/sh
# Downloads the artifact $1 of this CI run as soon as the job $2 uploaded it, and fails when that job did.
set -eu
until gh run download "$GITHUB_RUN_ID" --name "$1" 2>/dev/null; do
  build=$(gh run view "$GITHUB_RUN_ID" --json jobs --jq ".jobs[] | select(.name == \"$2\") | .conclusion")
  if [ -n "$build" ] && [ "$build" != success ]; then
    echo "$2: $build" >&2
    exit 1
  fi
  sleep 10
done
