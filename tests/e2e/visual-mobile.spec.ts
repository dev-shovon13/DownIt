import { expect, test } from "@playwright/test";
import { YT_URL, mockApi } from "./mock-api";

const FROZEN = new Date("2026-06-01T10:00:00Z");

test.describe("visual regression — mobile", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: FROZEN });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  });

  test("mobile homepage", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByTestId("recent-empty")).toBeVisible();
    await expect(page).toHaveScreenshot("mobile-home.png");
  });

  test("mobile results", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByTestId("url-input").fill(YT_URL);
    await page.getByTestId("analyze-button").click();
    await expect(page.getByTestId("media-result")).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.getByTestId("media-result")).toHaveScreenshot("mobile-results.png");
  });
});
