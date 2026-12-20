// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MediaResult } from "@/components/media/media-result";
import { MediaSkeleton } from "@/components/media/media-skeleton";
import { Ticket } from "@/components/downloads/ticket";
import { AnalysisError } from "@/components/downloader/analysis-error";
import { RecentTickets } from "@/components/history/recent-tickets";
import { useDownloads } from "@/lib/stores/downloads-store";
import { jsonResponse, makeJob, noCaptionsResult, ytResult } from "./fixtures";

const wrap = (ui: React.ReactNode) => render(<TooltipProvider>{ui}</TooltipProvider>);

beforeEach(() => {
  useDownloads.setState({ jobs: {}, order: [], loadState: "loaded", loadError: null, saved: {}, autoSave: {} });
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("MediaResult", () => {
  it("shows real metadata", () => {
    wrap(<MediaResult result={ytResult} />);
    expect(screen.getByTestId("media-title")).toHaveTextContent("Quarterly product walkthrough");
    expect(screen.getByTestId("media-author")).toHaveTextContent("Acme Studio");
    expect(screen.getAllByText("12:34").length).toBeGreaterThan(0);
    expect(screen.getByTestId("media-thumbnail")).toHaveAttribute("src", ytResult.media.thumbnailUrl);
    expect(screen.getByRole("link", { name: /Open original/ })).toHaveAttribute("href", ytResult.media.canonicalUrl);
  });

  it("switches between Video, Audio and Captions tabs", async () => {
    const user = userEvent.setup();
    wrap(<MediaResult result={ytResult} />);
    expect(within(screen.getByTestId("panel-video")).getAllByTestId("option-row")).toHaveLength(2);
    // Once in the size column, once in the phone-only details line.
    expect(screen.getAllByText("114 MB", { exact: false }).length).toBeGreaterThan(0);

    await user.click(screen.getByTestId("tab-audio"));
    expect(within(screen.getByTestId("panel-audio")).getByText("M4A · 128 kbps")).toBeInTheDocument();

    await user.click(screen.getByTestId("tab-captions"));
    const rows = within(screen.getByTestId("panel-captions")).getAllByTestId("caption-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Created by uploader");
    expect(rows[1]).toHaveTextContent("Auto-generated");
    expect(rows[1]).toHaveTextContent("Owner authorization required.");
    within(rows[1]).getAllByRole("button").forEach((b) => expect(b).toBeDisabled());
    within(rows[0]).getAllByRole("button").forEach((b) => expect(b).toBeEnabled());
  });

  it("shows clear empty states when captions and media are unavailable", async () => {
    const user = userEvent.setup();
    wrap(<MediaResult result={noCaptionsResult} />);
    expect(screen.getByTestId("tab-empty")).toHaveTextContent("Video files aren't available");
    expect(screen.getByTestId("tab-empty")).toHaveTextContent("official API doesn't provide");
    await user.click(screen.getByTestId("tab-captions"));
    expect(screen.getByTestId("tab-empty")).toHaveTextContent("No captions available for this video");
    expect(screen.getByTestId("tab-empty")).toHaveTextContent("YouTube Data API key");
  });

  it("starts a download and shows Processing on the same button", async () => {
    const user = userEvent.setup();
    const job = makeJob();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(202, { job }));
    wrap(<MediaResult result={ytResult} />);
    await user.click(screen.getAllByTestId("prepare-video")[0]);
    expect(fetchSpy).toHaveBeenCalledWith("/api/downloads", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(fetchSpy.mock.calls[0][1]!.body as string)).toEqual({
      analysisId: "analysis_1234",
      kind: "video",
      optionId: "p:1080",
      captionFormat: null,
    });
    const button = await screen.findByRole("button", { name: "MP4 · 1080p: processing" });
    expect(button).toHaveTextContent("Processing");
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAttribute("aria-disabled", "true");
    // The panel no longer lists tickets: the button carries the state.
    expect(screen.queryByTestId("ticket")).toBeNull();
    // Other formats still read Download.
    expect(screen.getAllByTestId("prepare-video")[1]).toHaveTextContent("Download");
  });

  it("offers Try again when the job failed", () => {
    const job = makeJob({ status: "failed", error: { code: "PROCESSING_FAILED", message: "Preparing the file failed." } });
    useDownloads.setState({ jobs: { [job.id]: job }, order: [job.id] });
    wrap(<MediaResult result={ytResult} />);
    expect(screen.getByRole("button", { name: "Try again: MP4 · 1080p" })).toBeEnabled();
  });

  it("offers Download when the job is ready", () => {
    const job = makeJob({
      status: "ready",
      downloadUrl: "/api/files/job_aaaaaaaa?t=abc",
      fileName: "walkthrough.mp4",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      sizeBytes: 1024,
    });
    useDownloads.setState({ jobs: { [job.id]: job }, order: [job.id] });
    wrap(<MediaResult result={ytResult} />);
    const link = screen.getByRole("link", { name: "Download MP4 · 1080p" });
    expect(link).toHaveAttribute("href", "/api/files/job_aaaaaaaa?t=abc");
    expect(link).toHaveAttribute("download", "walkthrough.mp4");
    expect(screen.queryByTestId("saved-note")).toBeNull();
  });

  it("says Downloaded once saved, and still lets the file be saved again", async () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const job = makeJob({
      status: "ready",
      downloadUrl: "/api/files/job_aaaaaaaa?t=abc",
      fileName: "walkthrough.mp4",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    useDownloads.setState({ jobs: { [job.id]: job }, order: [job.id] });
    wrap(<MediaResult result={ytResult} />);
    fireEvent.click(screen.getByRole("link", { name: "Download MP4 · 1080p" }));

    const again = await screen.findByRole("link", { name: "Download again: MP4 · 1080p" });
    expect(again).toHaveTextContent("Download again");
    expect(again).toHaveAttribute("href", "/api/files/job_aaaaaaaa?t=abc");
    expect(screen.getByTestId("saved-note")).toHaveTextContent("Downloaded");
    // Remembered across reloads.
    expect(Object.keys(JSON.parse(localStorage.getItem("downit-saved")!))).toEqual(["job_aaaaaaaa"]);
  });

  it("goes back to Download when a saved file has expired", () => {
    const job = makeJob({ status: "expired", expiresAt: new Date(Date.now() - 1000).toISOString() });
    useDownloads.setState({ jobs: { [job.id]: job }, order: [job.id], saved: { [job.id]: Date.now() } });
    wrap(<MediaResult result={ytResult} />);
    expect(screen.getAllByTestId("prepare-video")[0]).toHaveTextContent("Download");
    expect(screen.queryByTestId("saved-note")).toBeNull();
  });
});

describe("Ticket", () => {
  it.each([
    ["queued", "Queued", "Waiting to start"],
    ["processing", "Preparing", "Preparing file"],
  ] as const)("renders %s honestly, without invented progress", (status, label, stub) => {
    wrap(<Ticket job={makeJob({ status })} />);
    const ticket = screen.getByTestId("ticket");
    expect(ticket).toHaveAttribute("data-status", status);
    expect(screen.getByTestId("ticket-status")).toHaveTextContent(label);
    expect(ticket).toHaveTextContent(stub);
    expect(ticket.textContent).not.toMatch(/\d+%/);
  });

  it("renders a ready ticket with its expiry and download", async () => {
    wrap(
      <Ticket
        job={makeJob({
          status: "ready",
          downloadUrl: "/api/files/x?t=y",
          expiresAt: new Date(Date.now() + 42 * 60_000).toISOString(),
          sizeBytes: 5 * 1024 * 1024,
        })}
      />,
    );
    expect(screen.getByTestId("ticket-download")).toHaveAttribute("href", "/api/files/x?t=y");
    expect(screen.getByTestId("ticket-download")).toHaveTextContent(/^Download$/);
    expect(screen.getByTestId("ticket")).toHaveTextContent("5.0 MB");
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(screen.getByTestId("ticket-meta")).toHaveTextContent(/Valid until .* · in 4[12] min/);
  });

  it("renders failure and retries", async () => {
    const user = userEvent.setup();
    const failed = makeJob({ status: "failed", error: { code: "RESTRICTED", message: "Not permitted." } });
    useDownloads.setState({ jobs: { [failed.id]: failed }, order: [failed.id] });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(202, { job: { ...failed, status: "queued", error: null } }));
    wrap(<Ticket job={failed} />);
    expect(screen.getByTestId("ticket-meta")).toHaveTextContent("Not permitted.");
    await user.click(screen.getByTestId("ticket-retry"));
    await vi.waitFor(() => expect(useDownloads.getState().jobs[failed.id].status).toBe("queued"));
  });

  it("marks a saved ticket Downloaded and offers Download again", () => {
    const job = makeJob({ status: "ready", downloadUrl: "/api/files/x?t=y", expiresAt: new Date(Date.now() + 60_000).toISOString() });
    useDownloads.setState({ saved: { [job.id]: Date.now() } });
    wrap(<Ticket job={job} />);
    expect(screen.getByTestId("ticket-download")).toHaveTextContent("Download again");
    expect(screen.getByTestId("ticket-download")).toHaveAttribute("href", "/api/files/x?t=y");
    expect(screen.getByTestId("ticket")).toHaveTextContent("Downloaded");
  });

  it("renders expired tickets and offers to analyze again", async () => {
    const user = userEvent.setup();
    const onAnalyzeAgain = vi.fn();
    wrap(<Ticket job={makeJob({ status: "expired", expiresAt: new Date(Date.now() - 1000).toISOString() })} onAnalyzeAgain={onAnalyzeAgain} />);
    expect(screen.getByTestId("ticket")).toHaveAttribute("data-status", "expired");
    expect(screen.queryByTestId("ticket-download")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Analyze again/ }));
    expect(onAnalyzeAgain).toHaveBeenCalledWith("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("treats a ready ticket past expiry as expired", async () => {
    wrap(<Ticket job={makeJob({ status: "ready", downloadUrl: "/x", expiresAt: new Date(Date.now() - 5000).toISOString() })} />);
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(screen.getByTestId("ticket")).toHaveAttribute("data-status", "expired");
    expect(screen.queryByTestId("ticket-download")).toBeNull();
  });

  it("removes a history item", async () => {
    const user = userEvent.setup();
    const job = makeJob({ status: "failed" });
    useDownloads.setState({ jobs: { [job.id]: job }, order: [job.id] });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(200, { ok: true }));
    wrap(<Ticket job={job} removable />);
    await user.click(screen.getByRole("button", { name: "Remove No. 0007 from history" }));
    expect(fetchSpy).toHaveBeenCalledWith("/api/downloads/job_aaaaaaaa", expect.objectContaining({ method: "DELETE" }));
    await vi.waitFor(() => expect(useDownloads.getState().order).toEqual([]));
  });
});

describe("states", () => {
  it("renders error messages with recovery hints", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = wrap(<AnalysisError code="PRIVATE_CONTENT" message="This video is private." onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("This video is private");
    expect(screen.queryByTestId("analysis-retry")).toBeNull(); // not retryable
    rerender(
      <TooltipProvider>
        <AnalysisError code="NETWORK_ERROR" message="Offline" onRetry={onRetry} />
      </TooltipProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Can't reach DownIt");
    await user.click(screen.getByTestId("analysis-retry"));
    expect(onRetry).toHaveBeenCalled();
  });

  it.each(["INVALID_URL", "UNSUPPORTED_PLATFORM", "NOT_FOUND", "RESTRICTED", "PROVIDER_NOT_CONFIGURED", "TIMEOUT", "SOMETHING_ELSE"])(
    "has a title for %s",
    (code) => {
      wrap(<AnalysisError code={code} message="" />);
      expect(screen.getByRole("heading").textContent!.length).toBeGreaterThan(5);
    },
  );

  it("renders the empty state and skeleton", () => {
    wrap(<RecentTickets />);
    expect(screen.getByTestId("empty-state")).toHaveTextContent("No tickets yet");
    expect(screen.getByTestId("recent-empty")).toHaveTextContent("numbered ticket");
    wrap(<MediaSkeleton />);
    expect(screen.getByTestId("media-skeleton")).toHaveAttribute("aria-busy", "true");
  });
});
