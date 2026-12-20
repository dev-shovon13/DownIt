// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDownloads } from "@/lib/stores/downloads-store";
import { jsonResponse, makeJob } from "./fixtures";

const ready = (id: string) =>
  makeJob({ id, status: "ready", downloadUrl: `/api/files/${id}?sig=abc`, fileName: "walkthrough.mp4", sizeBytes: 1000 });

let clicks: { href: string; download: string }[];

beforeEach(() => {
  clicks = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ href: this.getAttribute("href") ?? "", download: this.download });
  });
  useDownloads.setState({ jobs: {}, order: [], autoSave: {}, saved: {}, loadState: "loaded" });
  localStorage.clear();
});

afterEach(() => vi.unstubAllGlobals());

describe("automatic download when a file is ready", () => {
  it("saves a job started in this tab once, when it turns ready", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(201, { job: makeJob({ id: "job_started1" }) })));
    await useDownloads.getState().start({ analysisId: "an_1", kind: "video", optionId: "y:137+140" });
    expect(clicks).toHaveLength(0);

    expect(useDownloads.getState().saveIfWaiting(ready("job_started1"))).toBe(true);
    expect(clicks).toEqual([{ href: "/api/files/job_started1?sig=abc", download: "walkthrough.mp4" }]);
    // …and remembers that this browser has the file.
    expect(useDownloads.getState().saved.job_started1).toEqual(expect.any(Number));
    expect(JSON.parse(localStorage.getItem("downit-saved")!)).toHaveProperty("job_started1");
    expect(document.querySelectorAll("a[hidden]")).toHaveLength(0);

    // A later poll or a second ready report never downloads it again.
    expect(useDownloads.getState().saveIfWaiting(ready("job_started1"))).toBe(false);
    expect(clicks).toHaveLength(1);
  });

  it("saves straight away when the server already has the file", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(200, { job: ready("job_reused01") })));
    await useDownloads.getState().start({ analysisId: "an_1", kind: "video", optionId: "y:18" });
    expect(clicks).toHaveLength(1);
  });

  it("never saves jobs this tab didn't ask for, or that failed", () => {
    expect(useDownloads.getState().saveIfWaiting(ready("job_history1"))).toBe(false);
    useDownloads.setState({ autoSave: { job_failed01: true } });
    expect(useDownloads.getState().saveIfWaiting(makeJob({ id: "job_failed01", status: "failed" }))).toBe(false);
    expect(clicks).toHaveLength(0);
  });
});
