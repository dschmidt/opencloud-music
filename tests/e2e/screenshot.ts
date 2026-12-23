import { expect, test } from "@playwright/test";
import { collapseSupportCard, signIn } from "./opencloud";

test.use({
  viewport: { width: 960, height: 540 },
  deviceScaleFactor: 2,
  colorScheme: "light",
  locale: "en-US",
  // The banner is an SVG in an <img>: only the browser flag stops its animation.
  launchOptions: {
    args: ["--force-prefers-reduced-motion", "--font-render-hinting=none"],
  },
});

test("screenshot for the README", async ({ page }) => {
  await collapseSupportCard(page);
  await signIn(page, "margaret", "demo");
  await page.goto("/music/connect");
  await expect(page.getByTestId("music-status")).toContainText("Connected");
  await page.screenshot({ path: "../../docs/site/screenshot.png" });
});
