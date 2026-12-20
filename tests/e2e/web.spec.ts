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

test("the new app is announced", async ({ page }) => {
  await signIn(page);
  await page.goto("/music");
  await page
    .getByTestId("music-coming-soon")
    .getByRole("link", { name: "connect a player" })
    .click();
  await expect(page).toHaveURL(/\/music\/connect/);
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
