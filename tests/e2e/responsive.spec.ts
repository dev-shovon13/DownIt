import { expect, test, type Locator, type Page } from "@playwright/test";
import { YT_URL, job, mockApi } from "./mock-api";

async function noHorizontalOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll, "page must not scroll horizontally").toBeLessThanOrEqual(client);
}

async function withinViewport(page: Page, locator: Locator) {
  const box = (await locator.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
  return box;
}

function overlaps(a: { x: number; y: number; width: number; height: number }, b: typeof a) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

const isPhone = (page: Page) => page.viewportSize()!.width < 640;

test.describe("responsive layout", () => {
  test("homepage: input above the fold, no overflow, no overlaps", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await noHorizontalOverflow(page);
    const input = await withinViewport(page, page.getByTestId("url-input"));
    const button = await withinViewport(page, page.getByTestId("analyze-button"));
    await expect(page.getByTestId("analyze-button")).toBeInViewport({ ratio: 1 });
    expect(overlaps(input, button)).toBe(false);
    expect(button.height).toBeGreaterThanOrEqual(44); // touch target
    const heading = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
    const header = (await page.locator("header").boundingBox())!;
    expect(heading.y).toBeGreaterThanOrEqual(header.y + header.height);
  });

  test("navigation adapts", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    if (isPhone(page)) {
      // App shell: no inline nav, no footer; a bottom tab bar pinned to the viewport.
      await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
      await expect(page.getByRole("contentinfo")).toBeHidden();
      const tabBar = page.getByRole("navigation", { name: "Mobile" });
      await expect(tabBar).toBeInViewport({ ratio: 1 });
      const bar = await withinViewport(page, tabBar);
      expect(bar.y + bar.height).toBeCloseTo(page.viewportSize()!.height, 0);
      for (const link of await tabBar.getByRole("link").all()) {
        const box = (await link.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44); // touch target
      }
      await expect(tabBar.getByRole("link", { name: "Download" })).toHaveAttribute("aria-current", "page");
      await tabBar.getByRole("link", { name: "History" }).click();
      await expect(page).toHaveURL(/\/history$/);
      await expect(tabBar.getByRole("link", { name: "History" })).toHaveAttribute("aria-current", "page");
      await page.goto("/privacy");
      await expect(tabBar.getByRole("link", { name: "About" })).toHaveAttribute("aria-current", "page");
      // Scrolled to the very bottom, the last content clears the tab bar.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const lastBlock = page.locator("main article > div > *").last();
      const last = (await lastBlock.boundingBox())!;
      const barNow = (await tabBar.boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual(barNow.y + 0.5);
    } else {
      const nav = page.getByRole("navigation", { name: "Main" });
      await expect(nav).toBeVisible();
      await expect(page.getByTestId("tab-bar")).toBeHidden();
      await nav.getByRole("link", { name: "History" }).click();
      await expect(page).toHaveURL(/\/history$/);
    }
    await noHorizontalOverflow(page);
  });

  test("results: media card, tabs and tickets adapt; skeleton matches layout", async ({ page }) => {
    await mockApi(page, { analyzeDelayMs: 2500 });
    await page.goto("/");
    await page.getByTestId("url-input").fill(YT_URL);
    await page.getByTestId("analyze-button").click();
    const skeleton = page.getByTestId("media-skeleton");
    await expect(skeleton).toBeVisible();
    const skeletonThumb = (await skeleton.locator("[data-slot=skeleton]").first().boundingBox())!;
    const skeletonBox = (await skeleton.boundingBox())!;

    await expect(page.getByTestId("media-result")).toBeVisible();
    const result = page.getByTestId("media-result");
    const thumb = (await page.getByTestId("media-thumbnail").boundingBox())!;
    const resultBox = (await result.boundingBox())!;
    expect(Math.abs(skeletonThumb.width - thumb.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(skeletonBox.width - resultBox.width)).toBeLessThanOrEqual(2);
    if (isPhone(page)) {
      // Stacked: thumbnail spans the card and sits above the title.
      const title = (await page.getByTestId("media-title").boundingBox())!;
      expect(title.y).toBeGreaterThan(thumb.y + thumb.height - 1);
    }

    for (const tab of ["tab-video", "tab-audio", "tab-captions"]) {
      await withinViewport(page, page.getByTestId(tab));
      const box = (await page.getByTestId(tab).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(isPhone(page) ? 40 : 32);
    }
    await page.getByTestId("tab-captions").click();
    await expect(page.getByTestId("caption-row").first()).toBeVisible();
    await noHorizontalOverflow(page);

    await page.getByTestId("tab-video").click();
    await page.getByTestId("prepare-video").first().click();
    const ready = page.getByTestId("prepare-video-ready");
    await expect(ready).toBeVisible({ timeout: 15_000 });
    await withinViewport(page, ready);
    const ticket = page.getByTestId("recent-tickets").getByTestId("ticket");
    await withinViewport(page, ticket);
    await withinViewport(page, ticket.getByTestId("ticket-download"));
    await noHorizontalOverflow(page);
  });

  test("history and its dialog fit the screen", async ({ page }) => {
    const jobs = Array.from({ length: 4 }, (_, i) =>
      job({
        id: `job_resp000${i}`,
        ticketNumber: i + 1,
        status: (["ready", "failed", "processing", "expired"] as const)[i],
        title: "A deliberately long video title that has to truncate gracefully on small screens without overflow",
        expiresAt: i === 0 ? new Date(Date.now() + 3_600_000).toISOString() : null,
        downloadUrl: i === 0 ? "/api/files/job_resp0000?t=x" : null,
        createdAt: new Date(Date.now() - i * 60_000).toISOString(),
      }),
    );
    await mockApi(page, { history: jobs });
    await page.goto("/history");
    await expect(page.getByTestId("history-list").getByTestId("ticket")).toHaveCount(4);
    await noHorizontalOverflow(page);
    for (const t of await page.getByTestId("ticket").all()) await withinViewport(page, t);
    await page.getByTestId("clear-history").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    const box = await withinViewport(page, dialog);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  });

  test("secondary pages don't overflow", async ({ page }) => {
    await mockApi(page);
    for (const path of ["/about", "/privacy", "/terms"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await noHorizontalOverflow(page);
    }
  });
});
