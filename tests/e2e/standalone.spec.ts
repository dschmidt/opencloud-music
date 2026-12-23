import { expect, test, type Page } from "@playwright/test";

const shellUrl =
  process.env.MUSIC_SHELL_URL ?? "https://music-shell.localhost:9500";
const navidromeUrl =
  process.env.NAVIDROME_URL ?? "https://navidrome.localhost:9500";

test.skip(
  process.env.STACK !== "next",
  "the shell runs in the stack of STACK=next, with a build of OpenCloud Web",
);

async function openShell(page: Page) {
  await page.addInitScript(() => {
    window.played = new Set();
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      window.played.add(this);
      return play.call(this);
    };
  });
  await page.goto(shellUrl);
}

const detected = (page: Page) => page.getByTestId("music-sign-in-detected");

test("the shell names the server at the address", async ({ page, baseURL }) => {
  const found = page.getByTestId("music-sign-in-found");
  await openShell(page);
  await expect(page.getByLabel("Server", { exact: true })).toHaveValue(navidromeUrl);
  await expect(detected(page)).toContainText(/^navidrome \d/);
  await expect(page.getByTestId("music-sign-in-protocol")).toHaveText("Subsonic");
  await expect(found).toBeVisible();
  await expect(page.getByTestId("music-collection-browser")).toHaveCount(0);

  await page.getByLabel("Server", { exact: true }).fill(baseURL!);
  await expect(detected(page)).toContainText(/^OpenCloud Music \S+/);
  await expect(page.getByTestId("music-sign-in-protocol")).toHaveText("Subsonic");
  await expect(page.getByLabel("App token")).toBeVisible();

  await page.getByLabel("Server", { exact: true }).fill("https://nothing.invalid");
  await expect(detected(page)).toHaveText(
    "No music server found at this address.",
  );
  await expect(found).toHaveCount(0);
  await expect(page.getByTestId("music-sign-in-submit")).toBeDisabled();
});

test("the shell signs in to Navidrome and plays from there", async ({
  page,
}) => {
  await openShell(page);
  await expect(detected(page)).toHaveText(/^navidrome /);
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password", { exact: true }).fill("wrong");
  await page.getByTestId("music-sign-in-submit").click();
  await expect(page.getByTestId("music-sign-in-failure")).toHaveText(
    /wrong username or password/i,
  );

  await page.getByLabel("Password", { exact: true }).fill("admin");
  await page.getByTestId("music-sign-in-submit").click();
  await page
    .getByTestId("music-collection-browser")
    .getByText("Test Artist", { exact: true })
    .dblclick();
  await expect(
    page.getByTestId("music-playlist").locator("tbody tr"),
  ).toHaveCount(3);
  await expect(page.getByTestId("music-browser-page-link")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...window.played].map((media) => [
          new URL(media.currentSrc).host,
          media.currentTime > 0,
        ]),
      ),
    )
    .toEqual([[new URL(navidromeUrl).host, true]]);
});
