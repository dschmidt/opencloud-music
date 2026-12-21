// Package opensubsonic holds what the OpenSubsonic API specifies: the generated
// types and routes, the envelope of every answer, and the error codes.
//
// The file `generated.go` is not committed: run `make backend-generate` after a
// checkout, and whenever the commit below changes. Renovate keeps it up to date.
package opensubsonic

// The spec is split across many files (endpoints/, responses/, schemas/)
// via $ref, so we fetch the whole repo tarball at the pinned commit.

//go:generate sh -c "rm -rf .cache && mkdir -p .cache && curl -fsSL https://github.com/opensubsonic/open-subsonic-api/archive/916f0804861c85b2fa019bc163d03629df275419.tar.gz | tar -xz -C .cache --strip-components=1"

// The OpenSubsonic spec uses relative `$ref`s across sibling
// directories (schemas/, responses/, endpoints/*/); oapi-codegen's
// loader can't follow them and silently drops every schema that hides
// behind such a ref. Bundle the multi-file spec into a single
// self-contained JSON first so the generator sees named component
// types.
//
//go:generate go run ../tools/bundle-openapi .cache/openapi/openapi.json .cache/openapi-bundled.json
//go:generate go tool oapi-codegen -config oapi-codegen.yaml .cache/openapi-bundled.json
