import { describe, expect, it } from "vitest";
import { shouldEmbedWorker } from "@/lib/jobs/embedded";

describe("shouldEmbedWorker", () => {
  it("is on in development and off in production when unset", () => {
    expect(shouldEmbedWorker({ NODE_ENV: "development" })).toBe(true);
    expect(shouldEmbedWorker({ NODE_ENV: "production" })).toBe(false);
    expect(shouldEmbedWorker({ NODE_ENV: "production", DOWNIT_EMBEDDED_WORKER: "" })).toBe(false);
  });

  it("follows an explicit flag either way", () => {
    expect(shouldEmbedWorker({ NODE_ENV: "production", DOWNIT_EMBEDDED_WORKER: "1" })).toBe(true);
    expect(shouldEmbedWorker({ NODE_ENV: "development", DOWNIT_EMBEDDED_WORKER: "0" })).toBe(false);
    expect(shouldEmbedWorker({ NODE_ENV: "development", DOWNIT_EMBEDDED_WORKER: " 0 " })).toBe(false);
  });
});
