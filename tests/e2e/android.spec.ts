import { writeFile } from "node:fs/promises";
import {
  _android as android,
  expect,
  test,
  type AndroidDevice,
  type Locator,
  type Page,
} from "@playwright/test";

const pkg = "io.github.dschmidt.opencloud_music";
const navidromeUrl = process.env.ANDROID_NAVIDROME_URL ?? "";
const recording = "/sdcard/music-e2e.mp4";
const castDevice = process.env.ANDROID_CAST_DEVICE ?? "";
const castStatus = process.env.ANDROID_CAST_STATUS ?? "";

test.skip(
  !navidromeUrl,
  "runs in the emulator of app/android, which sets ANDROID_NAVIDROME_URL",
);

let device: AndroidDevice;

test.beforeAll(async () => {
  [device] = await android.devices();
  await device.shell(`pm clear ${pkg}`);
  // without it the question for the permission lies on top of the app
  await device.shell(
    `pm grant ${pkg} android.permission.ACCESS_LOCAL_NETWORK`,
  );
});

test.afterAll(async () => {
  await device?.close();
});

/** records the screen until the returned function gets called, which saves the video */
function recordScreen(path: string) {
  const done = device.shell(
    `screenrecord --bit-rate 4000000 --time-limit 170 ${recording}`,
  );
  return async () => {
    await device.shell("pkill -INT screenrecord");
    await done;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await writeFile(path, await device.shell(`cat ${recording}`));
  };
}

/** taps where the element is on the screen, through Android: a system bar on top of it takes the tap */
async function tap(page: Page, element: Locator) {
  const box = await element.boundingBox();
  if (!box) {
    throw new Error("the element is not on the page");
  }
  const scale = await page.evaluate(() => window.devicePixelRatio);
  const layout = String(await device.shell("uiautomator dump /dev/tty"));
  const [, left, top] =
    /class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]/.exec(
      layout,
    ) ?? [];
  if (left === undefined) {
    throw new Error("no WebView on the screen");
  }
  const x = Math.round(Number(left) + (box.x + box.width / 2) * scale);
  const y = Math.round(Number(top) + (box.y + box.height / 2) * scale);
  await device.shell(`input tap ${x} ${y}`);
}

test("the Android app signs in to Navidrome and plays from there", async ({}, testInfo) => {
  const stopRecording = recordScreen(testInfo.outputPath("android.mp4"));
  const screenshot = (name: string) =>
    device.screenshot({ path: testInfo.outputPath(`android-${name}.png`) });
  try {
    await device.shell(
      `monkey -p ${pkg} -c android.intent.category.LAUNCHER 1`,
    );
    const page = await (await device.webView({ pkg })).page();

    const server = page.getByLabel("Server", { exact: true });
    await expect(server).toBeVisible({ timeout: 60_000 });
    await screenshot("start");
    await server.fill(navidromeUrl);
    await expect(page.getByTestId("music-sign-in-protocol")).toHaveText(
      "Subsonic",
    );
    await expect(page.getByTestId("music-sign-in-detected")).toContainText(
      /^navidrome \d/,
    );
    await page.getByLabel("Username").fill("admin");
    await page.getByLabel("Password", { exact: true }).fill("admin");
    await screenshot("sign-in");
    await page.getByTestId("music-sign-in-submit").click();

    await tap(page, page.getByRole("button", { name: /menu/i }).first());
    const close = page.getByRole("button", { name: "Close navigation menu" });
    await expect(close).toBeVisible();
    await page
      .getByTestId("music-collection-browser")
      .getByText("Test Artist", { exact: true })
      .dblclick();
    await expect(
      page.getByTestId("music-playlist").locator("tbody tr"),
    ).toHaveCount(3);
    await tap(page, close);
    await expect(close).toBeHidden();
    await expect(page.getByTestId("music-player-time")).toHaveText(
      /^0:0[1-9] \/ 0:20$/,
      {
        timeout: 15_000,
      },
    );
    await screenshot("playing");
  } finally {
    await stopRecording();
  }
});

test("the Android app plays on a Cast device of the network", async ({}, testInfo) => {
  test.skip(
    !castDevice,
    "runs with the fake device of app/android, which sets ANDROID_CAST_DEVICE",
  );
  const page = await (await device.webView({ pkg })).page();
  const fake = async () =>
    (await (await fetch(castStatus)).json()) as {
      running: boolean;
      player: string;
      loaded: string;
    };
  const reported = await page.evaluate(
    (addr) =>
      fetch("/api/presentation/receivers/test-speaker", {
        method: "PUT",
        body: JSON.stringify({ name: "Test Speaker", model: "Speaker", addr }),
      }).then((response) => response.status),
    castDevice,
  );
  expect(reported).toBe(204);

  await page.getByTestId("cast-button").click();
  const target = page.locator(".cast-menu-target", { hasText: "Test Speaker" });
  await expect(target).toBeVisible();
  await device.screenshot({ path: testInfo.outputPath("android-cast-menu.png") });
  await target.click();

  await expect
    .poll(async () => (await fake()).player, { timeout: 30_000 })
    .toBe("PLAYING");
  const { loaded } = await fake();
  expect(loaded).not.toContain("p=enc");
  const song = await page.evaluate(
    (url) =>
      fetch(url).then((response) => [
        response.status,
        response.headers.get("content-type"),
      ]),
    loaded,
  );
  expect(song).toEqual([200, expect.stringMatching(/^audio\//)]);
  await device.screenshot({
    path: testInfo.outputPath("android-cast-playing.png"),
  });

  await page.locator(".cast-menu-target").first().click();
  await expect.poll(async () => (await fake()).running).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("music-player-time")).toHaveText(
    /^0:\d\d \/ 0:20$/,
  );
});

/** what the media session of the app tells the system: its state and the title of its track */
async function mediaSession() {
  const sessions = String(await device.shell("dumpsys media_session"));
  const ours = sessions.slice(sessions.indexOf(`package=${pkg}`));
  return {
    state: /PlaybackState \{state=([A-Z]+)/.exec(ours)?.[1],
    title: /description=([^,]*)/.exec(ours)?.[1],
  };
}

test("the system shows what plays, and its buttons reach the player", async () => {
  const page = await (await device.webView({ pkg })).page();
  await expect(page.getByTestId("music-player-title")).toHaveText("First Tone");
  await expect
    .poll(mediaSession)
    .toEqual({ state: "PLAYING", title: "First Tone" });
  expect(String(await device.shell("dumpsys notification --noredact"))).toMatch(
    new RegExp(`pkg=${pkg}[\\s\\S]*?category=transport`),
  );

  await device.shell("input keyevent KEYCODE_MEDIA_NEXT");
  await expect
    .poll(mediaSession)
    .toEqual({ state: "PLAYING", title: "Second Tone" });
  await expect(page.getByTestId("music-player-title")).toHaveText(
    "Second Tone",
  );
  await device.shell("input keyevent KEYCODE_MEDIA_PAUSE");
  await expect
    .poll(mediaSession)
    .toEqual({ state: "PAUSED", title: "Second Tone" });
  await device.shell("input keyevent KEYCODE_MEDIA_PLAY");
  await expect
    .poll(mediaSession)
    .toEqual({ state: "PLAYING", title: "Second Tone" });

  await device.shell("input keyevent KEYCODE_HOME");
  await expect
    .poll(mediaSession, { timeout: 30_000 })
    .toEqual({ state: "PLAYING", title: "Third Tone" });
  await device.shell(`monkey -p ${pkg} -c android.intent.category.LAUNCHER 1`);
  await expect(page.getByTestId("music-player-title")).toHaveText("Third Tone");
});

test("the collection browses and plays as in Android Auto", async () => {
  const page = await (await device.webView({ pkg })).page();
  const browse = (args: { parentId?: string; play?: string }) =>
    page.evaluate(
      (args) =>
        (
          window as unknown as {
            __TAURI_INTERNALS__: {
              invoke: (cmd: string, args: unknown) => Promise<unknown>;
            };
          }
        ).__TAURI_INTERNALS__.invoke("plugin:media|browse", args),
      args,
    ) as Promise<{ items: { id: string; title: string }[] }>;
  const find = (items: { id: string; title: string }[], title: string) => {
    const item = items.find((it) => it.title === title);
    expect(item, `${title} in ${JSON.stringify(items)}`).toBeDefined();
    return item!.id;
  };

  const artists = find((await browse({})).items, "Artists");
  const artist = find(
    (await browse({ parentId: artists })).items,
    "Test Artist",
  );
  const album = find((await browse({ parentId: artist })).items, "Test Album");
  const song = find((await browse({ parentId: album })).items, "Second Tone");
  await browse({ play: song });
  await expect
    .poll(mediaSession)
    .toEqual({ state: "PLAYING", title: "Second Tone" });

  await device.shell("input keyevent KEYCODE_MEDIA_NEXT");
  await expect
    .poll(mediaSession)
    .toEqual({ state: "PLAYING", title: "Third Tone" });
  await device.shell("input keyevent KEYCODE_MEDIA_PAUSE");
  await expect
    .poll(mediaSession)
    .toEqual({ state: "PAUSED", title: "Third Tone" });
});

test("playback goes on after Android ended the app", async () => {
  await device.shell("input keyevent KEYCODE_HOME");
  const pid = String(await device.shell(`pidof ${pkg}`)).trim();
  await device.shell(`run-as ${pkg} kill -9 ${pid}`);
  await expect
    .poll(async () => String(await device.shell(`pidof ${pkg}`)).trim())
    .not.toBe(pid);

  await device.shell("cmd media_session dispatch play");
  await expect
    .poll(mediaSession, { timeout: 30_000 })
    .toEqual({ state: "PLAYING", title: "Third Tone" });
});
