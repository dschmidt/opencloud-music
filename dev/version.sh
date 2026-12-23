#!/bin/sh
# Prints the version of the checked out commit: the one from the tag in a release
# build, otherwise 0.0.0-dev+g<commit>.
case "${GITHUB_REF:-}" in
  refs/tags/v*) echo "${GITHUB_REF#refs/tags/v}" ;;
  *) echo "0.0.0-dev+g$(git rev-parse --short HEAD)" ;;
esac
