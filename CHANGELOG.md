# Changelog

## [1.2.0](https://github.com/dschmidt/opencloud-music/releases/tag/v1.2.0) - 2026-12-29

### ❤️ Thanks to all contributors! ❤️

@dschmidt

### ✨ Features

- feat(web): play on the devices of OpenCloud Cast [[#172](https://github.com/dschmidt/opencloud-music/pull/172)]

### 📚 Documentation

- docs: split the menu of the docs by reader [[#175](https://github.com/dschmidt/opencloud-music/pull/175)]
- docs: split the site into user and admin guide [[#137](https://github.com/dschmidt/opencloud-music/pull/137)]
- docs: name the component in branches and pull requests [[#131](https://github.com/dschmidt/opencloud-music/pull/131)]
- docs: add a security policy [[#103](https://github.com/dschmidt/opencloud-music/pull/103)]

### 📈 Enhancement

- feat(web): show spinners while the browser loads [[#159](https://github.com/dschmidt/opencloud-music/pull/159)]
- feat(web): collapse the browser to its tabs [[#158](https://github.com/dschmidt/opencloud-music/pull/158)]
- feat: update the radio stations live [[#149](https://github.com/dschmidt/opencloud-music/pull/149)]
- feat(web): play a removed track to its end [[#147](https://github.com/dschmidt/opencloud-music/pull/147)]
- feat(web): show the song a station plays [[#146](https://github.com/dschmidt/opencloud-music/pull/146)]
- feat: set covers for radio stations [[#145](https://github.com/dschmidt/opencloud-music/pull/145)]
- feat(web): play internet radio [[#142](https://github.com/dschmidt/opencloud-music/pull/142)]
- feat(backend): support internet radio [[#141](https://github.com/dschmidt/opencloud-music/pull/141)]
- feat(web): support OpenCloud 9.3 [[#148](https://github.com/dschmidt/opencloud-music/pull/148)]
- feat(backend): add security headers to all answers [[#144](https://github.com/dschmidt/opencloud-music/pull/144)]
- feat(backend): support the admin role [[#138](https://github.com/dschmidt/opencloud-music/pull/138)]
- feat(web): make the extension translatable [[#134](https://github.com/dschmidt/opencloud-music/pull/134)]
- feat(backend): filter the lists by music folder [[#130](https://github.com/dschmidt/opencloud-music/pull/130)]
- feat: browse by folder [[#129](https://github.com/dschmidt/opencloud-music/pull/129)]
- feat: add a mini player [[#120](https://github.com/dschmidt/opencloud-music/pull/120)]
- feat: add a search provider [[#119](https://github.com/dschmidt/opencloud-music/pull/119)]
- feat: implement web player [[#116](https://github.com/dschmidt/opencloud-music/pull/116)]
- Search in any folder [[#114](https://github.com/dschmidt/opencloud-music/pull/114)]
- Add infrastructure to build a frontend for OpenCloud 9.4 [[#113](https://github.com/dschmidt/opencloud-music/pull/113)]

### 🐛 Bug Fixes

- fix(web): show station dialogs on top of the navigation [[#157](https://github.com/dschmidt/opencloud-music/pull/157)]
- fix: correct the type of dependencyDashboard [[#152](https://github.com/dschmidt/opencloud-music/pull/152)]
- fix: space the parts of a search hit [[#121](https://github.com/dschmidt/opencloud-music/pull/121)]

### ✅ Tests

- test(web): stop the clock in the media session tests [[#133](https://github.com/dschmidt/opencloud-music/pull/133)]

### 📦️ Dependencies

- chore(deps): update dependency vue-tsc to v3.4.5 [[#173](https://github.com/dschmidt/opencloud-music/pull/173)]
- fix(deps): update github.com/opencloud-eu/libre-graph-api-go digest to 0b483fb [[#170](https://github.com/dschmidt/opencloud-music/pull/170)]
- chore(deps): update dependency vite to v8.4.6 [[#167](https://github.com/dschmidt/opencloud-music/pull/167)]
- chore(deps): update dependency vite to v8.4.5 [[#166](https://github.com/dschmidt/opencloud-music/pull/166)]
- chore(deps): update dependency vue-tsc to v3.4.4 [[#163](https://github.com/dschmidt/opencloud-music/pull/163)]
- fix(deps): update github.com/opencloud-eu/libre-graph-api-go digest to 2edcb30 [[#26](https://github.com/dschmidt/opencloud-music/pull/26)]
- chore(deps): update https://github.com/opensubsonic/open-subsonic-api digest to 916f080 [[#123](https://github.com/dschmidt/opencloud-music/pull/123)]
- chore(deps): update frontend core to v3.5.48 [[#124](https://github.com/dschmidt/opencloud-music/pull/124)]
- chore(deps): update golangci/golangci-lint-action action to v10 [[#109](https://github.com/dschmidt/opencloud-music/pull/109)]
- chore(deps): update pnpm to v12.30.1 [[#110](https://github.com/dschmidt/opencloud-music/pull/110)]
- chore(deps): update traefik docker tag to v3.8.3 [[#122](https://github.com/dschmidt/opencloud-music/pull/122)]
- chore(deps): update dependency vue-tsc to v3.4.3 [[#111](https://github.com/dschmidt/opencloud-music/pull/111)]
- chore(deps): update dependency vue-tsc to v3.4.2 [[#106](https://github.com/dschmidt/opencloud-music/pull/106)]

## [1.1.0](https://github.com/dschmidt/opencloud-music/releases/tag/v1.1.0) - 2026-12-18

### ❤️ Thanks to all contributors! ❤️

@dschmidt

### 🐛 Bug Fixes

- fix: serve files as attachments [[#99](https://github.com/dschmidt/opencloud-music/pull/99)]
- fix: list more than 10000 songs of one artist on OpenSearch [[#97](https://github.com/dschmidt/opencloud-music/pull/97)]
- fix: list songs beyond 10000 on OpenSearch [[#95](https://github.com/dschmidt/opencloud-music/pull/95)]
- fix: sort the byYear album list by year [[#81](https://github.com/dschmidt/opencloud-music/pull/81)]
- fix: allow search3 with more than 500 songs [[#80](https://github.com/dschmidt/opencloud-music/pull/80)]
- fix: send the year of albums in lists [[#78](https://github.com/dschmidt/opencloud-music/pull/78)]

### 📈 Enhancement

- feat: leave out audio files without an artist [[#96](https://github.com/dschmidt/opencloud-music/pull/96)]

### 📦️ Dependencies

- chore(deps): update dependency vite to v8.4.4 [[#98](https://github.com/dschmidt/opencloud-music/pull/98)]

## [1.0.0](https://github.com/dschmidt/opencloud-music/releases/tag/v1.0.0) - 2026-12-18

### ❤️ Thanks to all contributors! ❤️

@dschmidt

### ✨ Features

- feat: answer in XML [[#58](https://github.com/dschmidt/opencloud-music/pull/58)]
- feat: announce support for POST [[#57](https://github.com/dschmidt/opencloud-music/pull/57)]
- feat: publish the image for arm64 [[#30](https://github.com/dschmidt/opencloud-music/pull/30)]
- feat: add an opencloud-compose module [[#12](https://github.com/dschmidt/opencloud-music/pull/12)]

### 📚 Documentation

- docs: tidy up the README [[#74](https://github.com/dschmidt/opencloud-music/pull/74)]
- docs: cover another reverse proxy in the web player guide [[#73](https://github.com/dschmidt/opencloud-music/pull/73)]
- docs: show the music view in the README [[#71](https://github.com/dschmidt/opencloud-music/pull/71)]
- docs: cover another Traefik in the install guide [[#67](https://github.com/dschmidt/opencloud-music/pull/67)]
- docs: explain how to update [[#37](https://github.com/dschmidt/opencloud-music/pull/37)]
- docs: overhaul documentation and branding [[#13](https://github.com/dschmidt/opencloud-music/pull/13)]

### 📈 Enhancement

- feat: restyle the music view [[#66](https://github.com/dschmidt/opencloud-music/pull/66)]
- feat: add a debug server with health checks [[#64](https://github.com/dschmidt/opencloud-music/pull/64)]

### 🐛 Bug Fixes

- fix: compare exact names for covers [[#61](https://github.com/dschmidt/opencloud-music/pull/61)]
- fix: report a wrong app token everywhere [[#53](https://github.com/dschmidt/opencloud-music/pull/53)]
- fix: accept every parameter by POST [[#52](https://github.com/dschmidt/opencloud-music/pull/52)]
- fix: serve songs and covers by their ID [[#47](https://github.com/dschmidt/opencloud-music/pull/47)]
- fix: list every song of albums without track numbers [[#48](https://github.com/dschmidt/opencloud-music/pull/48)]
- fix: leave album lists without data empty [[#50](https://github.com/dschmidt/opencloud-music/pull/50)]
- fix: find artists and albums with special characters [[#49](https://github.com/dschmidt/opencloud-music/pull/49)]
- fix: play random songs from the whole library [[#34](https://github.com/dschmidt/opencloud-music/pull/34)]
- fix: list the whole library [[#28](https://github.com/dschmidt/opencloud-music/pull/28)]
- fix: take the version from the git tag [[#29](https://github.com/dschmidt/opencloud-music/pull/29)]
- fix: allow search3 with a count of 0 [[#8](https://github.com/dschmidt/opencloud-music/pull/8)]
- fix: page the results of search3 [[#7](https://github.com/dschmidt/opencloud-music/pull/7)]
- fix: send the content type of songs [[#5](https://github.com/dschmidt/opencloud-music/pull/5)]
- fix: take the album cover from the first track [[#6](https://github.com/dschmidt/opencloud-music/pull/6)]
- fix: check the credentials on ping [[#9](https://github.com/dschmidt/opencloud-music/pull/9)]

### ✅ Tests

- test: retry the sign-in of the E2E tests [[#54](https://github.com/dschmidt/opencloud-music/pull/54)]
- chore: move the E2E tests to tests/e2e [[#46](https://github.com/dschmidt/opencloud-music/pull/46)]
- test: add acceptance tests [[#24](https://github.com/dschmidt/opencloud-music/pull/24)]

### 📦️ Dependencies

- chore(deps): update golang:1.27-alpine docker digest to 8a75a68 [[#23](https://github.com/dschmidt/opencloud-music/pull/23)]
- chore(deps): update dependencies [[#27](https://github.com/dschmidt/opencloud-music/pull/27)]
