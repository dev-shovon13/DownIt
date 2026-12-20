import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { YT_URL, job, mockApi } from "./mock-api";

async function audit(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(summary, `${label} accessibility violations`).toEqual([]);
}

async function settle(page: Page) {
  // Let entrance animations finish so contrast is measured on final colors.
  await page.waitForTimeout(700);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`accessibility (${scheme})`, () => {
    test.use({ colorScheme: scheme });

    test("homepage", async ({ page }) => {
      await mockApi(page);
      await page.goto("/");
      await settle(page);
      await audit(page, `home ${scheme}`);
    });

    test("results, every tab, with tickets", async ({ page }) => {
      // Three full axe scans plus a ticket lifecycle: ~30s alone, more under parallel load.
      test.slow();
      await mockApi(page);
      await page.goto("/");
      await page.getByTestId("url-input").fill(YT_URL);
      await page.getByTestId("analyze-button").click();
      await expect(page.getByTestId("media-result")).toBeVisible();
      await page.getByTestId("prepare-video").first().click();
      await expect(page.getByTestId("prepare-video-ready")).toBeVisible({ timeout: 15_000 });
      await settle(page);
      await audit(page, `results/video ${scheme}`);
      await page.getByTestId("tab-audio").click();
      await settle(page);
      await audit(page, `results/audio ${scheme}`);
      await page.getByTestId("tab-captions").click();
      await settle(page);
      await audit(page, `results/captions ${scheme}`);
    });

    test("error state", async ({ page }) => {
      await mockApi(page, { analysis: () => ({ status: 451, code: "RESTRICTED", message: "This video is restricted." }) });
      await page.goto("/");
      await page.getByTestId("url-input").fill(YT_URL);
      await page.getByTestId("analyze-button").click();
      await expect(page.getByTestId("analysis-error")).toBeVisible();
      await settle(page);
      await audit(page, `error ${scheme}`);
    });

    test("history", async ({ page }) => {
      await mockApi(page, {
        history: [
          job({ id: "job_a11y0001", ticketNumber: 2, status: "ready", expiresAt: new Date(Date.now() + 3_600_000).toISOString(), downloadUrl: "/api/files/job_a11y0001?t=x" }),
          job({ id: "job_a11y0002", ticketNumber: 1, status: "failed", error: { code: "RESTRICTED", message: "Not permitted." } }),
        ],
      });
      await page.goto("/history");
      await expect(page.getByTestId("history-list")).toBeVisible();
      await settle(page);
      await audit(page, `history ${scheme}`);
    });

    test("secondary pages", async ({ page }) => {
      await mockApi(page);
      for (const path of ["/about", "/privacy", "/terms"]) {
        await page.goto(path);
        await audit(page, `${path} ${scheme}`);
      }
    });
  });
}
