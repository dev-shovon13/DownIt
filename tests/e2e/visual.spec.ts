import { expect, test, type Page } from "@playwright/test";
import { YT_URL, job, mockApi } from "./mock-api";

/**
 * Visual regression baselines (desktop). Times are frozen so ticket
 * timestamps render identically on every run.
 */
const FROZEN = new Date("2026-06-01T10:00:00Z");

async function prepare(page: Page, scheme: "light" | "dark" = "light") {
  await page.clock.install({ time: FROZEN });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
}

async function results(page: Page) {
  await page.getByTestId("url-input").fill(YT_URL);
  await page.getByTestId("analyze-button").click();
  await expect(page.getByTestId("media-result")).toBeVisible();
  await page.waitForTimeout(400);
}

test.describe("visual regression — desktop", () => {
  test("homepage light", async ({ page }) => {
    await prepare(page);
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByTestId("recent-empty")).toBeVisible();
    await expect(page).toHaveScreenshot("home-light.png", { fullPage: true });
  });

  test("homepage dark", async ({ page }) => {
    await prepare(page, "dark");
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByTestId("recent-empty")).toBeVisible();
    await expect(page).toHaveScreenshot("home-dark.png", { fullPage: true });
  });

  test("analysis loading", async ({ page }) => {
    await prepare(page);
    await mockApi(page, { analyzeDelayMs: 30_000 });
    await page.goto("/");
    await page.getByTestId("url-input").fill(YT_URL);
    await page.getByTestId("analyze-button").click();
    await expect(page.getByTestId("media-skeleton")).toBeVisible();
    await expect(page.getByTestId("media-skeleton")).toHaveScreenshot("loading.png");
  });

  test("results: video, audio, captions", async ({ page }) => {
    await prepare(page);
    await mockApi(page);
    await page.goto("/");
    await results(page);
    await expect(page.getByTestId("media-result")).toHaveScreenshot("results-video.png");
    await page.getByTestId("tab-audio").click();
    await expect(page.getByTestId("media-result")).toHaveScreenshot("results-audio.png");
    await page.getByTestId("tab-captions").click();
    await expect(page.getByTestId("media-result")).toHaveScreenshot("results-captions.png");
  });

  test("success state with a ready ticket", async ({ page }) => {
    await prepare(page);
    await mockApi(page);
    await page.goto("/");
    await results(page);
    await page.getByTestId("prepare-video").first().click();
    await page.clock.runFor(8000);
    await expect(page.getByTestId("prepare-video-ready")).toBeVisible();
    await expect(page.getByTestId("media-result")).toHaveScreenshot("results-ready.png", { mask: [page.locator("[data-sonner-toaster]")] });
  });

  test("error state", async ({ page }) => {
    await prepare(page);
    await mockApi(page, { analysis: () => ({ status: 404, code: "NOT_FOUND", message: "This video doesn't exist or was removed." }) });
    await page.goto("/");
    await page.getByTestId("url-input").fill(YT_URL);
    await page.getByTestId("analyze-button").click();
    await expect(page.getByTestId("analysis-error")).toBeVisible();
    await expect(page.locator("main")).toHaveScreenshot("error.png");
  });

  test("history", async ({ page }) => {
    await prepare(page);
    const t = (m: number) => new Date(FROZEN.getTime() + m * 60_000).toISOString();
    await mockApi(page, {
      history: [
        job({ id: "job_vis00001", ticketNumber: 4, status: "ready", createdAt: t(-5), expiresAt: t(55), downloadUrl: "/api/files/job_vis00001?t=x", sizeBytes: 182_452_224 }),
        job({ id: "job_vis00002", ticketNumber: 3, status: "processing", kind: "audio", formatLabel: "M4A · 128 kbps", createdAt: t(-6) }),
        job({ id: "job_vis00003", ticketNumber: 2, status: "failed", kind: "caption", formatLabel: "SRT · English", createdAt: t(-30), error: { code: "RESTRICTED", message: "The connected account isn't permitted to download this caption track." } }),
        job({ id: "job_vis00004", ticketNumber: 1, status: "expired", createdAt: t(-200), expiresAt: t(-140) }),
      ],
    });
    await page.goto("/history");
    await expect(page.getByTestId("history-list").getByTestId("ticket")).toHaveCount(4);
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("history.png", { fullPage: true });
  });
});
