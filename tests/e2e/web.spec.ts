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

test("the track details stay in the Music app", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();
  await page.getByTestId("music-player-details").click();
  await expect(page.locator("#app-sidebar")).toBeVisible();
  await page.getByRole("button", { name: "Application Switcher" }).click();
  await page.locator("#app-switcher-dropdown").getByText("Files").click();
  await expect(page).toHaveURL(/\/files\//);
  await expect(page.locator("#files-view")).toBeVisible();
  await expect(page.locator("#app-sidebar")).toBeHidden();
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
