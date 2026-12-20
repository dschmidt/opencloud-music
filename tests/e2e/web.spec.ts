import { expect, test } from "@playwright/test";
import { signIn } from "./opencloud";
import { subsonic } from "./subsonic";

test(
  "an OpenCloud Web without the progress bar gets the placeholder",
  { tag: "@legacy" },
  async ({ page }) => {
    await signIn(page);
    await page.goto("/music");
    await expect(page.getByTestId("music-placeholder")).toContainText(
      "OpenCloud 9.4 or newer",
    );
    await expect(
      page.getByText("Connected to music backend as admin"),
    ).toBeVisible();
  },
);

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
  await expect(remove).toBeVisible();
  const after = (await remove.boundingBox())!;
  expect(after.y).toBeGreaterThan(before.y);
});

test("the extension in OpenCloud Web reaches the service", async ({ page }) => {
  await signIn(page);
  await page.goto("/music/connect");
  await expect(
    page.getByText("Connected to music backend as admin"),
  ).toBeVisible();
  await expect(page.getByTestId("music-placeholder")).toBeHidden();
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
