import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;

const viewports = {
  "mobile-375": { width: 375, height: 812 },
  "mobile-390": { width: 390, height: 844 },
  "tablet-768": { width: 768, height: 1024 },
  "laptop-1366": { width: 1366, height: 768 },
  "desktop-1920": { width: 1920, height: 1080 },
} as const;

const mobile = (name: "mobile-375" | "mobile-390") => ({
  ...devices["Desktop Chrome"],
  viewport: viewports[name],
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled", caret: "hide" },
  },
  use: {
    baseURL,
    trace: "retain-on-failure",
    colorScheme: "light",
    locale: "en-US",
    timezoneId: "UTC",
  },
  projects: [
    // Full user journeys + accessibility: one desktop and one phone.
    { name: "laptop-1366", use: { ...devices["Desktop Chrome"], viewport: viewports["laptop-1366"] }, testIgnore: /visual/ },
    { name: "mobile-390", use: mobile("mobile-390"), testMatch: /(journeys|responsive|a11y)\.spec\.ts/ },
    // Layout checks at every required size.
    { name: "mobile-375", use: mobile("mobile-375"), testMatch: /responsive\.spec\.ts/ },
    { name: "tablet-768", use: { ...devices["Desktop Chrome"], viewport: viewports["tablet-768"] }, testMatch: /responsive\.spec\.ts/ },
    { name: "desktop-1920", use: { ...devices["Desktop Chrome"], viewport: viewports["desktop-1920"] }, testMatch: /responsive\.spec\.ts/ },
    // Visual regression baselines.
    { name: "visual-desktop", use: { ...devices["Desktop Chrome"], viewport: viewports["laptop-1366"] }, testMatch: /visual\.spec\.ts/ },
    { name: "visual-mobile", use: mobile("mobile-390"), testMatch: /visual-mobile\.spec\.ts/ },
  ],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      SESSION_SECRET: process.env.SESSION_SECRET ?? "e2e-only-secret-e2e-only-secret-0123456789",
      DATA_DIR: ".data/e2e",
    },
  },
});
