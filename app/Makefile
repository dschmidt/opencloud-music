ifndef VERSION_CONFIG
export VERSION_CONFIG := {"version":"$(shell ../dev/version.sh)"}
endif

.PHONY: install icons web generate music dist dist-web dev linux-image linux linux-e2e android-project android-image android android-emulator-up android-emulator-down android-e2e

install:
	pnpm install

# every icon of every platform comes from the one of the Music app, into gen/ of a mobile platform once it exists
icons:
	pnpm tauri icon ../frontend/src/assets/icon.svg

web:
	../dev/build-web.sh

generate:
	$(MAKE) -C ../backend generate

music:
	$(MAKE) -C .. frontend-build

# what the app carries: OpenCloud Web, and the Music app among its apps
dist-web: web
	rm -rf dist && cp -r ../.cache/web/dist dist

# a build of the Cast app of opencloud-cast, for playing on other devices: CAST_DIST=<its frontend/dist>
CAST_DIST ?=

dist: dist-web music
	mkdir -p dist/assets/apps && cp -r ../frontend/dist dist/assets/apps/music
	[ -z "$(CAST_DIST)" ] || cp -r "$(CAST_DIST)" dist/assets/apps/cast

# the Music app comes from its dev server: MUSIC_EXTENSION_ENTRY=<URL of its remoteEntry.mjs>
dev: install icons dist-web generate
	MUSIC_WEB_DIST=$(abspath ../.cache/web/dist) pnpm tauri dev --config "$$VERSION_CONFIG"

OWN = chown -R $(shell id -u):$(shell id -g)
STACK_NETWORK ?= $(or $(COMPOSE_PROJECT_NAME),opencloud-music)_opencloud-net

LINUX_RUN = docker run --rm -v $(abspath ..):/src -e VERSION_CONFIG -e CARGO_TARGET_DIR=/src/app/src-tauri/target/linux \
	-v music-linux-cargo:/root/.cargo/registry -v music-linux-go:/root/go -v music-android-pnpm:/pnpm-store -e pnpm_config_store_dir=/pnpm-store

linux-image:
	docker build -t opencloud-music-linux linux

# AppImage, deb and rpm, on the Ubuntu of the CI in the image of linux/, so that they run on older systems too
linux: linux-image dist generate
	$(LINUX_RUN) -w /src/app opencloud-music-linux sh -c \
		'pnpm install --frozen-lockfile && make icons && linux/gstreamer.sh pnpm tauri build --bundles appimage,deb,rpm --config "$$VERSION_CONFIG"; code=$$?; $(OWN) src-tauri node_modules dist; exit $$code'

# tests the AppImage of `make linux` against the Navidrome of `make docker-up`
linux-e2e:
	$(LINUX_RUN) --shm-size=1g --network $(STACK_NETWORK) opencloud-music-linux sh -c \
		'E2E_WORKDIR=/tmp/e2e TAURI_DRIVER_LOG=/src/app/src-tauri/target/linux/tauri-driver.log /src/app/linux/e2e.sh; code=$$?; $(OWN) /src/tests/e2e/test-results; exit $$code'

ANDROID_RUN = docker run --rm --device /dev/kvm -v $(abspath ..):/src -e VERSION_CONFIG \
	-v music-android-gradle:/root/.gradle -v music-android-cargo:/root/.cargo/registry -v music-android-go:/root/go -v music-android-pnpm:/pnpm-store -e pnpm_config_store_dir=/pnpm-store

# the Android project of Tauri, with our activity, which keeps the page clear of the system bars
android-project:
	[ -d src-tauri/gen/android ] || pnpm tauri android init --ci
	cp android/MainActivity.kt src-tauri/gen/android/app/src/main/java/io/github/dschmidt/opencloud_music/
	$(MAKE) icons

android-image:
	docker build -t opencloud-music-android android

# a debug APK for the emulator, in the image of android/, signed with the debug key of the repository,
# so that one build installs over another
android: android-image dist generate
	$(ANDROID_RUN) -w /src/app opencloud-music-android sh -c \
		'mkdir -p /root/.android && cp android/debug.keystore /root/.android/ && pnpm install --frozen-lockfile && make android-project && pnpm tauri android build --apk --debug --target x86_64 --config "$$VERSION_CONFIG"; code=$$?; $(OWN) src-tauri node_modules dist; exit $$code'

# the emulator keeps running in its container, on the network of `make docker-up` for Navidrome
ANDROID_EMULATOR = music-android-emulator
android-emulator-up: android-image
	$(ANDROID_RUN) -d --name $(ANDROID_EMULATOR) --network $(STACK_NETWORK) opencloud-music-android \
		sh -c '/src/app/android/e2e.sh boot && sleep infinity'

android-emulator-down:
	docker rm -f $(ANDROID_EMULATOR)

# installs the APK of `make android` and tests it, in the emulator of `make android-emulator-up`
android-e2e:
	docker exec $(ANDROID_EMULATOR) sh -c \
		'E2E_WORKDIR=/tmp/e2e /src/app/android/e2e.sh test; code=$$?; $(OWN) /src/tests/e2e/test-results; exit $$code'
