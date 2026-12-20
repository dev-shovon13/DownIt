import { expect, test, type Page } from "@playwright/test";
import { FB_URL, YT_URL, fbAnalysisNoCaptions, job, mockApi } from "./mock-api";

const visible = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:visible`);

async function analyze(page: Page, url: string) {
  await page.getByTestId("url-input").fill(url);
  await page.getByTestId("analyze-button").click();
  await expect(page.getByTestId("media-result")).toBeVisible();
}

test.describe("downloader journeys", () => {
  test("1. homepage shows the downloader immediately", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your media. Your way.");
    const input = page.getByTestId("url-input");
    await expect(input).toBeVisible();
    await expect(input).toBeInViewport();
    await expect(page.getByTestId("analyze-button")).toBeInViewport();
    await expect(page.getByTestId("analyze-button")).toHaveText(/Analyze Video/);
    await expect(page.getByTestId("platform-indicators")).toContainText("YouTube");
    await expect(page.getByTestId("empty-state")).toBeVisible();
  });

  test("2. pasting a valid YouTube URL analyzes it", async ({ page, context }) => {
    const api = await mockApi(page);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/");
    await page.evaluate((u) => navigator.clipboard.writeText(u), "https://youtu.be/dQw4w9WgXcQ?si=share");
    await page.getByTestId("paste-button").click();
    await expect(page.getByTestId("url-input")).toHaveValue("https://youtu.be/dQw4w9WgXcQ?si=share");
    await expect(page.getByTestId("media-title")).toHaveText(/Quarterly product walkthrough/);
    expect(api.analyzeCalls).toEqual(["https://youtu.be/dQw4w9WgXcQ?si=share"]);
  });

  test("3. a valid Facebook URL is detected and analyzed", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByTestId("url-input").fill(FB_URL);
    await expect(page.locator('[data-testid="platform-indicators"] [data-active]')).toHaveText("Facebook");
    await page.getByTestId("url-input").press("Enter");
    await expect(page.getByTestId("media-title")).toHaveText(fbAnalysisNoCaptions.media.title);
  });

  test("4. an invalid URL shows a validation error without calling the API", async ({ page }) => {
    const api = await mockApi(page);
    await page.goto("/");
    await page.getByTestId("url-input").fill("not a link at all");
    await page.getByTestId("analyze-button").click();
    await expect(page.getByTestId("url-error")).toContainText("doesn't look like a link");
    await expect(page.getByTestId("url-input")).toHaveAttribute("aria-invalid", "true");
    expect(api.analyzeCalls).toHaveLength(0);
  });

  test("5. an unsupported URL is explained", async ({ page }) => {
    const api = await mockApi(page);
    await page.goto("/");
    await page.getByTestId("url-input").fill("https://vimeo.com/76979871");
    await page.getByTestId("url-input").press("Enter");
    await expect(page.getByTestId("url-error")).toContainText("YouTube and Facebook video links only");
    expect(api.analyzeCalls).toHaveLength(0);
  });

  test("5b. server-side errors (private video) are explained", async ({ page }) => {
    await mockApi(page, { analysis: () => ({ status: 403, code: "PRIVATE_CONTENT", message: "This video is private." }) });
    await page.goto("/");
    await page.getByTestId("url-input").fill(YT_URL);
    await page.getByTestId("analyze-button").click();
    const error = page.getByTestId("analysis-error");
    await expect(error).toHaveAttribute("data-code", "PRIVATE_CONTENT");
    await expect(error).toContainText("This video is private");
  });

  test("6. analysis shows a loading state", async ({ page }) => {
    await mockApi(page, { analyzeDelayMs: 1200 });
    await page.goto("/");
    await page.getByTestId("url-input").fill(YT_URL);
    await page.getByTestId("analyze-button").click();
    await expect(page.getByTestId("media-skeleton")).toBeVisible();
    await expect(page.getByTestId("analyze-button")).toHaveText(/Analyzing/);
    await expect(page.getByTestId("analyze-button")).toBeDisabled();
    await expect(page.getByTestId("media-result")).toBeVisible();
    await expect(page.getByTestId("media-skeleton")).toHaveCount(0);
  });

  test("7–8. results render and tabs switch", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await analyze(page, YT_URL);
    await expect(page.getByTestId("media-author")).toHaveText("Acme Studio");
    await expect(page.getByTestId("panel-video").getByTestId("option-row")).toHaveCount(3);
    await page.getByTestId("tab-audio").click();
    await expect(page.getByTestId("panel-audio")).toContainText("M4A · 128 kbps");
    await page.getByTestId("tab-captions").click();
    await expect(page.getByTestId("caption-row")).toHaveCount(3);
    await expect(page.getByTestId("caption-row").nth(2)).toContainText("channel owner");
    await page.getByTestId("tab-video").click();
    await expect(page.getByTestId("panel-video")).toBeVisible();
  });

  test("9. unavailable captions show a clear empty state", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await analyze(page, FB_URL);
    await page.getByTestId("tab-captions").click();
    const empty = page.getByTestId("panel-captions").getByTestId("tab-empty");
    await expect(empty).toContainText("No captions available for this video");
    await expect(empty).toContainText("Facebook didn't return caption tracks");
    await page.getByTestId("tab-audio").click();
    await expect(page.getByTestId("panel-audio").getByTestId("tab-empty")).toContainText("FFmpeg");
  });

  test("10. Download shows Processing, then the file saves by itself", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await analyze(page, YT_URL);
    const row = page.getByTestId("panel-video").getByTestId("option-row").first();
    const action = row.locator("[data-state]");
    await expect(action).toHaveText(/Download/);
    const autoSaved = page.waitForEvent("download", { timeout: 15_000 });
    await row.getByTestId("prepare-video").click();
    await expect(action).toHaveAttribute("data-state", "processing");
    await expect(action).toHaveText(/Processing/);
    expect((await autoSaved).suggestedFilename()).toBe("walkthrough.mp4");
    // Once saved, the row says so and the button offers the same file again.
    await expect(action).toHaveAttribute("data-state", "saved");
    await expect(action).toHaveText(/Download again/);
    await expect(row.getByTestId("saved-note")).toHaveText("Downloaded");
    await expect(page.getByText("No. 0001 is downloading")).toBeVisible();
    // The ticket is still issued, in Recent tickets, and the button saves the file again.
    await expect(page.getByTestId("recent-tickets").getByTestId("ticket")).toContainText("No. 0001");
    const [again] = await Promise.all([page.waitForEvent("download"), action.click()]);
    expect(again.suggestedFilename()).toBe("walkthrough.mp4");
    // Remembered after a reload, in the recent tickets too.
    await page.reload();
    await expect(page.getByTestId("recent-tickets").getByTestId("ticket-download")).toHaveAttribute("aria-label", "Download again: No. 0001");
    await expect(page.getByTestId("recent-tickets").getByTestId("ticket")).toContainText("Downloaded");
  });

  test("11. a failed download is reported and can be retried", async ({ page }) => {
    await mockApi(page, { scenario: "fail" });
    await page.goto("/");
    await analyze(page, YT_URL);
    const row = page.getByTestId("panel-video").getByTestId("option-row").nth(1);
    await row.getByTestId("prepare-video").click();
    await expect(row.locator("[data-state]")).toHaveAttribute("data-state", "failed", { timeout: 15_000 });
    await expect(row.getByRole("button", { name: /^Try again/ })).toBeEnabled();
    await expect(page.getByText("No. 0001 failed")).toBeVisible();
    const ticket = page.getByTestId("recent-tickets").getByTestId("ticket");
    await expect(ticket).toContainText("The platform didn't return the file.");
    const autoSaved = page.waitForEvent("download", { timeout: 15_000 });
    await ticket.getByTestId("ticket-retry").click();
    await expect(ticket).toHaveAttribute("data-status", "ready", { timeout: 15_000 });
    expect((await autoSaved).suggestedFilename()).toBe("walkthrough.mp4");
  });

  test("12. an expired download can't be redeemed and offers re-analysis", async ({ page }) => {
    await page.clock.install();
    const api = await mockApi(page, { scenario: "expired" });
    await page.goto("/");
    await analyze(page, YT_URL);
    const row = page.getByTestId("panel-video").getByTestId("option-row").first();
    await row.getByTestId("prepare-video").click();
    const ticket = page.getByTestId("recent-tickets").getByTestId("ticket");
    await expect(ticket).toHaveAttribute("data-status", "ready", { timeout: 15_000 });
    await page.clock.fastForward("01:00");
    await expect(ticket).toHaveAttribute("data-status", "expired");
    // The format's button goes back to Download, which prepares a fresh file.
    await expect(row.locator("[data-state]")).toHaveAttribute("data-state", "idle");
    await expect(ticket.getByTestId("ticket-download")).toHaveCount(0);
    await expect(ticket).toContainText("File deleted");
    await ticket.getByRole("button", { name: "Analyze again" }).click();
    await expect.poll(() => api.analyzeCalls.length).toBe(2);
  });

  test("13–14. history lists jobs and items can be removed", async ({ page }) => {
    const ready = job({
      id: "job_ready001",
      ticketNumber: 3,
      status: "ready",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      downloadUrl: "/api/files/job_ready001?t=x",
      fileName: "walkthrough.mp4",
      sizeBytes: 182_452_224,
    });
    const failed = job({ id: "job_failed01", ticketNumber: 2, status: "failed", kind: "caption", formatLabel: "SRT · English", error: { code: "RESTRICTED", message: "Not permitted for this account." }, createdAt: new Date(Date.now() - 60_000).toISOString() });
    const expired = job({ id: "job_expird01", ticketNumber: 1, status: "expired", kind: "audio", formatLabel: "M4A · 128 kbps", expiresAt: new Date(Date.now() - 3_600_000).toISOString(), createdAt: new Date(Date.now() - 7_200_000).toISOString() });
    await mockApi(page, { history: [ready, failed, expired] });
    await page.goto("/history");
    const list = page.getByTestId("history-list");
    await expect(list.getByTestId("ticket")).toHaveCount(3);
    await expect(list.getByTestId("ticket").first()).toContainText("No. 0003");
    await expect(list.getByTestId("ticket").first()).toContainText("174 MB");
    await expect(list.getByTestId("ticket").nth(1)).toContainText("Not permitted for this account.");
    await expect(list.getByTestId("ticket").nth(2)).toHaveAttribute("data-status", "expired");

    await page.getByRole("button", { name: /^Ready/ }).click();
    await expect(list.getByTestId("ticket")).toHaveCount(1);
    await page.getByRole("button", { name: /^All/ }).click();

    await page.getByRole("button", { name: "Remove No. 0002 from history" }).click();
    await expect(list.getByTestId("ticket")).toHaveCount(2);
    await expect(page.getByText("No. 0002 removed from history")).toBeVisible();

    await page.getByTestId("clear-history").click();
    await expect(page.getByRole("alertdialog")).toContainText("2 tickets");
    await page.getByTestId("confirm-clear").click();
    await expect(page.getByTestId("history-empty")).toBeVisible();
  });

  test("13b. homepage shows recent tickets", async ({ page }) => {
    await mockApi(page, { history: [job({ id: "job_recent01", ticketNumber: 9, status: "processing" })] });
    await page.goto("/");
    await expect(page.getByTestId("recent-tickets").getByTestId("ticket")).toContainText("No. 0009");
  });

  test("15–16. theme switches and persists across reloads", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).not.toHaveClass(/dark/);
    await visible(page, "theme-toggle").click();
    await page.getByTestId("theme-dark").click();
    await expect(html).toHaveClass(/dark/);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.reload();
    await expect(html).toHaveClass(/dark/);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(bg);
    await visible(page, "theme-toggle").click();
    await page.getByTestId("theme-light").click();
    await expect(html).not.toHaveClass(/dark/);
  });

  test("17. keyboard navigation and Enter submission", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    const input = page.getByTestId("url-input");
    for (let i = 0; i < 12 && !(await input.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press("Tab");
    }
    await expect(input).toBeFocused();
    await page.keyboard.type(YT_URL);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("media-result")).toBeVisible();

    const videoTab = page.getByTestId("tab-video");
    await videoTab.focus();
    const outline = await videoTab.evaluate((el) => getComputedStyle(el).outlineStyle + getComputedStyle(el).boxShadow);
    expect(outline).not.toBe("nonenone");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("tab-audio")).toBeFocused();
    await expect(page.getByTestId("panel-audio")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.locator("[data-testid=panel-audio] button, [data-testid=panel-audio]").first()).toBeFocused();
  });

  test("reduced motion stops decorative animation", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockApi(page, { history: [job({ id: "job_proc0001", status: "processing" })] });
    await page.goto("/");
    // Homepage rows: the spinner and the status dot hold still.
    await expect(page.getByTestId("ticket-spinner").first()).toHaveCSS("animation-name", "none");
    await expect(page.getByTestId("ticket-status").first().locator("span").first()).toHaveCSS("animation-name", "none");
    // History: the full ticket's running seam stops too.
    await page.goto("/history");
    const seam = page.locator("[data-testid=ticket] .ticket-seam").first();
    await expect(seam).toHaveCSS("animation-name", "none");
  });

  test("favicon, app icons and the web app manifest are served", async ({ page, request }) => {
    await mockApi(page);
    await page.goto("/");
    const head = page.locator("head");
    await expect(head.locator('link[rel="icon"][href^="/favicon.ico"]')).toHaveCount(1);
    await expect(head.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveCount(1);
    await expect(head.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    const manifestHref = await head.locator('link[rel="manifest"]').getAttribute("href");
    expect(manifestHref).toBeTruthy();

    const ico = await request.get("/favicon.ico");
    expect(ico.ok()).toBe(true);
    expect((await ico.body()).subarray(0, 4)).toEqual(Buffer.from([0, 0, 1, 0])); // ICO header

    const manifest = await (await request.get(manifestHref!)).json();
    expect(manifest).toMatchObject({ name: "DownIt", display: "standalone", start_url: "/" });
    for (const icon of manifest.icons as Array<{ src: string }>) {
      const res = await request.get(icon.src);
      expect(res.ok(), icon.src).toBe(true);
      expect(res.headers()["content-type"]).toContain("image/png");
    }
  });
});
