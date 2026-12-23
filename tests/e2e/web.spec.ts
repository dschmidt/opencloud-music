import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./opencloud";
import { subsonic } from "./subsonic";

test("the player plays an artist of the collection", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();

  const rows = page.getByTestId("music-playlist").locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("First Tone");
  await expect(page.getByTestId("music-player-time")).toHaveText(
    /^0:0[1-9] \/ 0:20$/,
    { timeout: 15_000 },
  );
});

test("the progress bar follows the track", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();
  const bar = page
    .getByTestId("music-progress-bar")
    .locator("[role=progressbar]");
  for (const progress of [5, 15]) {
    await expect
      .poll(async () => Number(await bar.getAttribute("aria-valuenow")))
      .toBeGreaterThan(progress);
  }
});

test("a click beside the entries clears the selection", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();
  const playlist = page.getByTestId("music-playlist");
  const rows = playlist.locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "Current track details" }).click();
  const details = page.locator("#app-sidebar");
  const title = rows.nth(2).getByRole("cell").nth(1);

  await title.click();
  await expect(details).toContainText("Track details");
  const { height } = (await playlist.boundingBox())!;
  await playlist.click({ position: { x: 100, y: height - 10 } });
  await expect(details).toContainText("Current track details");

  await title.click();
  await expect(details).not.toContainText("Current track details");
  await page.getByTestId("music-playlist-summary").click();
  await expect(details).toContainText("Current track details");
});

test("a track that leaves the playlist plays to its end", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();
  const rows = page.getByTestId("music-playlist").locator("tbody tr");
  await expect(rows).toHaveCount(3);
  const second = await rows.nth(1).getByRole("cell").nth(1).innerText();
  const time = page.getByTestId("music-player-time");
  await expect(time).toHaveText(/^0:0[2-9]/, { timeout: 15_000 });

  await rows.first().getByRole("cell").nth(1).click();
  await page.keyboard.press("Delete");
  await expect(rows).toHaveCount(2);
  const title = page.getByTestId("music-player-title");
  await expect(title).toHaveText("First Tone");
  await expect(time).toHaveText(/^0:(0[5-9]|1)/, { timeout: 15_000 });
  await expect(title).toHaveText(second, { timeout: 25_000 });
});

test("a second right click opens the menu at another row", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();
  const rows = page.getByTestId("music-playlist").locator("tbody tr");
  await expect(rows).toHaveCount(3);
  const remove = page.getByRole("menuitem", { name: "Remove from playlist" });

  await rows.nth(0).getByRole("cell", { name: "First Tone", exact: true }).click({
    button: "right",
  });
  await expect(remove).toBeVisible();
  const before = (await remove.boundingBox())!;
  await rows.nth(2).getByRole("cell", { name: "0:20" }).click({
    button: "right",
  });
  await expect(async () => {
    const after = (await remove.boundingBox({ timeout: 1_000 }))!;
    expect(after.y).toBeGreaterThan(before.y);
  }).toPass({ timeout: 15_000 });
});

test("the collection tree adds several selected albums", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  const collection = page.getByTestId("music-collection-browser");
  const artists = collection.getByRole("treeitem");
  await artists.filter({ hasText: "Test Artist" }).click();
  await artists
    .filter({ hasText: "Bare Artist" })
    .click({ modifiers: ["Control"] });
  await expect(collection.getByRole("treeitem", { selected: true })).toHaveCount(2);
  await artists.filter({ hasText: "Test Artist" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to playlist" }).click();
  await expect(
    page.getByTestId("music-playlist").locator("tbody tr"),
  ).toHaveCount(5);
});

test("the collection tree unfolds an artist with the keyboard", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/music");
  const artist = page
    .getByTestId("music-collection-browser")
    .getByRole("treeitem", { name: "Test Artist" });
  await artist.click();
  await artist.press("ArrowRight");
  await expect(artist).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByTestId("music-collection-browser").getByText("Test Album"),
  ).toBeVisible();
});

test("the browser has room and leads to the connect page", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  const browser = page.getByTestId("music-browser");
  await expect
    .poll(async () => (await browser.boundingBox())?.width)
    .toBeGreaterThan(350);
  await page.getByTestId("music-browser-page-link").click();
  await expect(page).toHaveURL(/\/music\/connect$/);
});

test("the extension in OpenCloud Web reaches the service", async ({ page }) => {
  await signIn(page);
  await page.goto("/music/connect");
  await expect(
    page.getByText("Connected to music backend as admin"),
  ).toBeVisible();
  const banner = page.getByRole("img", { name: "OpenCloud Music" });
  expect(
    await banner.evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
});

test("the extension links to the app tokens", async ({ page }) => {
  await signIn(page);
  await page.goto("/music/connect");
  await page.getByRole("link", { name: "app token" }).click();
  await expect(page.locator("#preferences-panel-app-tokens")).toBeVisible();
});

test("the extension has the version of the service", async ({ request }) => {
  const { external_apps } = await (await request.get("/config.json")).json();
  const { serverVersion } = await subsonic(request, "ping");
  expect(external_apps.find((app) => app.id === "music").version).toBe(
    serverVersion,
  );
});

const searchBar = (page: Page) => page.locator("#files-global-search-bar input");

test("the search bar finds the collection", async ({ page }) => {
  await signIn(page);
  await page.goto("/files/spaces/personal/admin");
  await searchBar(page).fill("test");
  await expect(
    page.getByTestId("music-search-hit-artist").filter({ hasText: "Test Artist" }),
  ).toBeVisible();
  await expect(
    page.getByTestId("music-search-hit-album").filter({ hasText: "Test Album" }),
  ).toBeVisible();
});

test("a search hit plays behind the current track", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Bare Artist", { exact: true })
    .dblclick();
  const rows = page.getByTestId("music-playlist").locator("tbody tr");
  await expect(rows).toHaveCount(2);

  await searchBar(page).fill("first");
  await page
    .getByTestId("music-search-hit-track")
    .filter({ hasText: "First Tone" })
    .getByTestId("music-search-hit-play")
    .click();

  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText("First Tone");
  await expect(page.getByTestId("music-player-title")).toHaveText("First Tone");
});

test("a click on a search hit opens the collection filtered by it", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/files/spaces/personal/admin");
  await searchBar(page).fill("test");
  await page
    .getByTestId("music-search-hit-artist")
    .filter({ hasText: "Test Artist" })
    .getByTestId("music-search-hit-show")
    .click();
  await expect(page).toHaveURL(/\/music\/?$/);
  await expect(page.getByLabel("Filter the collection")).toHaveValue(
    "Test Artist",
  );
});

test("the search bar finds nothing of the collection in a folder without music", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/files/spaces/personal/admin/no-music");
  await page.getByRole("button", { name: /^Location filter/ }).click();
  await page.getByRole("menuitem", { name: "Current folder" }).click();
  await expect(
    page.getByRole("button", { name: "Location filter: Current folder" }),
  ).toBeVisible();
  await searchBar(page).fill("test");
  const filesAndCollection = 2;
  await expect(page.getByText("No results")).toHaveCount(filesAndCollection);
  await expect(page.getByTestId("music-search-hit-artist")).toHaveCount(0);
});

test("the mini player goes on in the other apps and leads back", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();
  await expect(page.getByTestId("music-player-title")).toHaveText("First Tone");

  await page.getByRole("button", { name: "Application Switcher" }).click();
  await page.locator("#app-switcher-dropdown").getByText("Files").click();
  await expect(page).toHaveURL(/\/files\//);
  const miniPlayer = page.getByTestId("music-mini-player");
  await expect(miniPlayer.getByTestId("music-player-title")).toHaveText(
    "First Tone",
  );
  await miniPlayer.getByTestId("music-player-toggle").click();
  await expect(miniPlayer.getByTestId("music-player-toggle")).toHaveAttribute(
    "aria-label",
    "Play",
  );

  await miniPlayer.getByTestId("music-player-seek").fill("2");
  await expect(miniPlayer.getByTestId("music-player-seek")).toHaveValue("2");

  await miniPlayer.getByTestId("music-mini-player-collapse").click();
  await expect(miniPlayer.getByTestId("music-player-title")).toBeHidden();
  await miniPlayer.getByTestId("music-mini-player-expand").click();
  await miniPlayer.getByTestId("music-mini-player-open").click();
  await expect(page).toHaveURL(/\/music\/?$/);
  await expect(miniPlayer).toBeHidden();
});

test("the mini player moves into a window that stays on top", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();
  await expect(page.getByTestId("music-player-title")).toHaveText("First Tone");
  await page.getByRole("button", { name: "Application Switcher" }).click();
  await page.locator("#app-switcher-dropdown").getByText("Files").click();

  await page.getByTestId("music-mini-player-window").click();
  await expect(page.getByTestId("music-mini-player")).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.documentPictureInPicture.window?.document.querySelector(
            '[data-testid="music-player-window"] [data-testid="music-player-title"]',
          )?.textContent,
      ),
    )
    .toBe("First Tone");

  await page.evaluate(() =>
    document.documentElement.setAttribute("data-color-scheme", "dark"),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.documentPictureInPicture.window?.document.documentElement.getAttribute(
          "data-color-scheme",
        ),
      ),
    )
    .toBe("dark");

  await page.evaluate(() => window.documentPictureInPicture.window?.close());
  await expect(page.getByTestId("music-mini-player")).toBeVisible();
});

test.afterEach(async ({ request }) => {
  const { internetRadioStations } = await subsonic(
    request,
    "getInternetRadioStations",
  );
  for (const { id, name } of internetRadioStations.internetRadioStation) {
    if (name.startsWith("Web Radio"))
      await subsonic(request, "deleteInternetRadioStation", { id });
  }
});

test("a radio station gets added, plays, changes and goes", async ({ page }) => {
  await page.route("https://radio.example.com/**", (route) =>
    route.fulfill({
      contentType: "audio/mpeg",
      body: readFileSync(new URL("./fixtures/01-first.mp3", import.meta.url)),
    }),
  );
  await signIn(page);
  await page.goto("/music");
  await page.getByRole("tab", { name: "Radio" }).click();
  const browser = page.getByTestId("music-radio-browser");

  await page.getByTestId("music-radio-add").click();
  const dialog = page.getByRole("dialog", { name: "Add station" });
  await dialog.getByLabel("Name").fill("Web Radio");
  await dialog
    .getByLabel("Address of the stream")
    .fill("http://radio.example.com/live");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog).toBeHidden();

  const stream = page.waitForRequest("https://radio.example.com/live");
  await browser.getByText("Web Radio", { exact: true }).dblclick();
  expect(new URL((await stream).frame().url()).pathname).toBe(
    "/api/music/radio",
  );
  expect((await (await stream).allHeaders()).referer).toBeUndefined();
  await expect(page.getByTestId("music-player-title")).toHaveText("Web Radio");
  await expect(page.getByTestId("music-player-time")).toHaveText("Live");
  await expect(browser.locator("[aria-current]")).toHaveText("Web Radio");
  await expect(page.getByTestId("music-playlist")).not.toContainText(
    "Web Radio",
  );
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.getByRole("button", { name: "Station details" }).click();
  await expect(page.locator("#app-sidebar")).toContainText(
    "http://radio.example.com/live",
  );
  await page.getByRole("button", { name: "Station details" }).click();

  await browser
    .getByText("Web Radio", { exact: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const editor = page.getByRole("dialog", { name: "Edit station" });
  await editor.getByLabel("Name").fill("Web Radio 2");
  await editor.getByRole("button", { name: "Choose from OpenCloud" }).click();
  const picker = page.frameLocator(".file-picker-modal iframe");
  await picker.getByText("station-cover").click();
  await expect(editor.locator("img")).toBeVisible();
  await expect(editor.getByLabel("Name")).toHaveValue("Web Radio 2");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(browser.locator("img")).toBeVisible();
  await expect(page.getByTestId("music-player-bar").locator("img")).toBeVisible();
  await expect(page.getByTestId("music-player-title")).toHaveText(
    "Web Radio 2",
  );

  const picked = await browser.locator("img").getAttribute("src");
  await browser.getByText("Web Radio 2").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await editor
    .getByTestId("music-station-cover-file")
    .setInputFiles(
      fileURLToPath(new URL("./fixtures/station-cover.png", import.meta.url)),
    );
  await expect(editor.locator("img")).toBeVisible();
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toBeHidden();
  await expect(browser.locator("img")).toBeVisible();
  await expect(browser.locator("img")).not.toHaveAttribute("src", picked!);

  await browser.getByText("Web Radio 2").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page
    .getByRole("dialog", { name: "Delete station" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(browser.getByText("Web Radio 2")).toBeHidden();
});

test("the dialogs of the radio stations open on top of the navigation of a small screen", async ({
  page,
}) => {
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/music");
  await page.getByRole("button", { name: "Show navigation menu" }).click();
  await page.getByRole("tab", { name: "Radio" }).click();
  const stations = page.getByTestId("music-radio-browser");
  const station = stations.getByText("Small Radio", { exact: true });
  const choose = async (action: string) => {
    await station.click({ button: "right" });
    await page
      .getByRole("dialog", { name: "Small Radio" })
      .getByRole("button", { name: action, exact: true })
      .click();
  };

  await page.getByTestId("music-radio-add").click();
  const dialog = page.getByRole("dialog", { name: "Add station" });
  await dialog.getByLabel("Name").click();
  await page.keyboard.type("Small Radio");
  await dialog.getByLabel("Address of the stream").click();
  await page.keyboard.type("https://radio.example.com/small");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog).toBeHidden();
  await expect(station).toBeVisible();

  await choose("Edit");
  const editor = page.getByRole("dialog", { name: "Edit station" });
  await editor.getByRole("button", { name: "Cancel" }).click();
  await expect(editor).toBeHidden();
  await expect(station).toBeVisible();

  await choose("Delete");
  const question = page.getByRole("dialog", { name: "Delete station" });
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(station).toBeHidden();
  await expect(stations).toBeVisible();
});

test("the browser collapses to its tabs", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  const tab = page.getByRole("tab", { name: "Collection" });
  const browser = page.getByTestId("music-collection-browser");
  const getWidth = async () =>
    (await page.locator("#web-nav-sidebar").boundingBox())!.width;
  await expect(browser).toBeVisible();
  const width = await getWidth();

  await tab.click();
  await expect(browser).toBeHidden();
  await expect(tab).toBeVisible();
  expect(await getWidth()).toBeLessThan(60);

  const reloaded = page.waitForResponse((response) =>
    response.url().includes("/rest/getArtists"),
  );
  await tab.click();
  await reloaded;
  await expect(browser).toBeVisible();
  expect(await getWidth()).toBe(width);
});

test("a station plays once the service answers again", async ({
  page,
  request,
}) => {
  await subsonic(request, "createInternetRadioStation", {
    name: "Web Radio",
    streamUrl: "https://radio.example.com/live",
  });
  await page.route("https://radio.example.com/**", (route) =>
    route.fulfill({
      contentType: "audio/mpeg",
      body: readFileSync(new URL("./fixtures/01-first.mp3", import.meta.url)),
    }),
  );
  await page.route(
    "**/api/music/radio",
    (route) =>
      route.fulfill({
        status: 502,
        contentType: "text/html",
        headers: { "Content-Security-Policy": "default-src 'self'" },
        body: "<title>Bad Gateway</title>",
      }),
    { times: 1 },
  );
  await signIn(page);
  await page.goto("/music");
  await page.getByRole("tab", { name: "Radio" }).click();
  const station = page
    .getByTestId("music-radio-browser")
    .getByText("Web Radio", { exact: true });

  await station.dblclick();
  await expect(
    page.getByText('"Web Radio" could not be played'),
  ).toBeVisible();

  const stream = page.waitForRequest("https://radio.example.com/live");
  await station.dblclick();
  await stream;
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
});

test("the collection loads again when its tab opens again", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/music");
  const browser = page.getByTestId("music-collection-browser");
  const artist = browser.getByRole("treeitem", { name: /Test Artist/ }).first();
  await artist.getByText("Test Artist", { exact: true }).click();
  await page.keyboard.press("ArrowRight");
  const album = browser.getByText("Test Album", { exact: true });
  await expect(album).toBeVisible();

  await page.getByRole("tab", { name: "Radio" }).click();
  const reloaded = ["getArtists", "getArtist"].map((endpoint) =>
    page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith(`/${endpoint}`),
    ),
  );
  await page.getByRole("tab", { name: "Collection" }).click();
  await expect(album).toBeVisible();
  await Promise.all(reloaded);
});

test("the radio stations follow changes from elsewhere", async ({
  page,
  request,
}) => {
  const authorization = await signIn(page);
  const { value: drives } = await (
    await request.get("/graph/v1.0/me/drives", { headers: { authorization } })
  ).json();
  const { root } = drives.find(
    ({ driveType }: { driveType: string }) => driveType === "personal",
  );
  const coverUrl = `${root.webDavUrl}/web-radio-cover.png`;
  const picture = readFileSync(
    new URL("./fixtures/station-cover.png", import.meta.url),
  );
  const upload = () =>
    request.put(coverUrl, { headers: { authorization }, data: picture });
  const id = (await upload()).headers()["oc-fileid"];

  const watching = page.waitForResponse(
    (response) =>
      response.request().method() === "PROPFIND" &&
      response.url().endsWith("/.apps/music/radio") &&
      response.status() === 207,
  );
  await page.goto("/music");
  await page.getByRole("tab", { name: "Radio" }).click();
  await watching;
  const browser = page.getByTestId("music-radio-browser");
  let loads = 0;
  page.on("request", (sent) => {
    if (sent.url().includes("getInternetRadioStations")) loads++;
  });

  await subsonic(request, "createInternetRadioStation", {
    name: "Web Radio Elsewhere",
    streamUrl: "https://radio.example.com/live",
    coverArt: id,
  });
  await expect(browser.getByText("Web Radio Elsewhere")).toBeVisible();
  const cover = browser
    .getByRole("treeitem", { name: /Web Radio Elsewhere/ })
    .locator("img");
  await expect(cover).toBeVisible();

  const before = await cover.getAttribute("src");
  await upload();
  await expect(cover).not.toHaveAttribute("src", before!);
  await request.delete(coverUrl, { headers: { authorization } });
  await expect(cover).toBeHidden();

  loads = 0;
  await page.getByTestId("music-radio-add").click();
  const dialog = page.getByRole("dialog", { name: "Add station" });
  await dialog.getByLabel("Name").fill("Web Radio Here");
  await dialog
    .getByLabel("Address of the stream")
    .fill("https://radio.example.com/live");
  const changed = page.waitForResponse((response) =>
    response.url().includes("createInternetRadioStation"),
  );
  await dialog.getByRole("button", { name: "Add" }).click();
  await changed;
  await expect(browser.getByText("Web Radio Here")).toBeVisible();
  await page.waitForTimeout(1500);
  expect(loads).toBe(1);
});

test("a radio station shows the song it plays", async ({ page }) => {
  const allowAll = { "Access-Control-Allow-Origin": "*" };
  let song: object = {};
  await page.route("https://radio.example.com/**", (route) =>
    route.fulfill({
      contentType: "audio/mpeg",
      headers: {
        ...allowAll,
        "Access-Control-Expose-Headers": "X-Audalaxy-Channelkey",
        "X-Audalaxy-Channelkey": "web-radio",
      },
      body: Buffer.concat(
        Array(20).fill(
          readFileSync(new URL("./fixtures/01-first.mp3", import.meta.url)),
        ),
      ),
    }),
  );
  await page.route(
    "https://api.streamabc.net/metadata/channel/web-radio.json",
    (route) => route.fulfill({ headers: allowAll, json: song }),
  );
  await page.route("https://covers.example.com/**", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: readFileSync(
        new URL("./fixtures/station-cover.png", import.meta.url),
      ),
    }),
  );
  song = {
    artist: "Radio Artist",
    song: "Radio Song",
    start_timestamp: Math.floor(Date.now() / 1000) - 60,
    duration: 300,
    cover: "https://covers.example.com/song.png",
  };
  await signIn(page);
  await page.goto("/music");
  await page.getByRole("tab", { name: "Radio" }).click();
  await page.getByTestId("music-radio-add").click();
  const dialog = page.getByRole("dialog", { name: "Add station" });
  await dialog.getByLabel("Name").fill("Web Radio");
  await dialog
    .getByLabel("Address of the stream")
    .fill("https://radio.example.com/live");
  await dialog.getByRole("button", { name: "Add" }).click();
  await page
    .getByTestId("music-radio-browser")
    .getByText("Web Radio", { exact: true })
    .dblclick();

  await expect(page.getByTestId("music-player-title")).toHaveText("Radio Song");
  await expect(page.getByTestId("music-player-subtitle")).toHaveText(
    "Radio Artist · Web Radio",
  );
  await expect(page.getByTestId("music-player-time")).toHaveText(
    /^Live · 1:\d\d \/ 5:00$/,
  );
  await expect(
    page.getByTestId("music-player-cover").locator("canvas"),
  ).toBeVisible();
});

test("OpenCloud Web itself does not let a station play", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  const blocked = await page.evaluate(
    () =>
      new Promise((resolve) => {
        document.addEventListener("securitypolicyviolation", (event) =>
          resolve([event.effectiveDirective, event.blockedURI]),
        );
        new Audio("https://radio.example.com/live").play().catch(() => {});
      }),
  );
  expect(blocked).toEqual(["media-src", "https://radio.example.com/live"]);
});
