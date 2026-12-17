.PHONY: help build run test lint format generate tidy

VERSION ?= 0.0.0-dev

help:
	@echo "  generate         regenerate Subsonic server stubs from the pinned OpenSubsonic spec"
	@echo "  build            build ./bin/opencloud-music (runs generate first)"
	@echo "  build-linux-ARCH build the binary for the Docker image, like build-linux-arm64"
	@echo "  run              build + run the server with OC_URL=https://localhost:9200 insecure"
	@echo "  test             go test ./..."
	@echo "  lint             golangci-lint run"
	@echo "  format           gofmt -w ."
	@echo "  tidy             go mod tidy"

generate:
	go generate ./...

build: generate
	CGO_ENABLED=0 go build -o bin/opencloud-music ./cmd/music

build-linux-%:
	CGO_ENABLED=0 GOOS=linux GOARCH=$* go build \
		-ldflags "-X github.com/opencloud-eu/opencloud-music/pkg/version.String=$(VERSION)" \
		-o bin/linux-$*/opencloud-music ./cmd/music

run: build
	MUSIC_HTTP_ADDR=:9111 OC_URL=https://localhost:9200 OC_INSECURE=true ./bin/opencloud-music server

test: generate
	go test ./...

lint: generate
	golangci-lint run

format:
	gofmt -w .

tidy:
	go mod tidy
