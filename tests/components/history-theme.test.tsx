// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HistoryView } from "@/components/history/history-view";
import { ThemeToggle } from "@/components/navigation/theme-toggle";
import { useDownloads } from "@/lib/stores/downloads-store";
import { jsonResponse, makeJob } from "./fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/history" }));

beforeEach(() => {
  useDownloads.setState({ jobs: {}, order: [], loadState: "loaded", loadError: null });
});
afterEach(() => vi.restoreAllMocks());

const wrap = (ui: React.ReactNode) => render(<TooltipProvider>{ui}</TooltipProvider>);

describe("HistoryView", () => {
  it("shows an empty state", () => {
    wrap(<HistoryView />);
    expect(screen.getByTestId("history-empty")).toHaveTextContent("No tickets yet");
  });

  it("shows loading and error states", async () => {
    useDownloads.setState({ loadState: "loading" });
    const { unmount } = wrap(<HistoryView />);
    expect(screen.getByTestId("history-loading")).toBeInTheDocument();
    unmount();
    const { ApiError } = await import("@/lib/api/client");
    useDownloads.setState({ loadState: "error", loadError: new ApiError("NETWORK_ERROR", "x", 0) });
    wrap(<HistoryView />);
    expect(screen.getByTestId("history-error")).toHaveTextContent("Can't reach DownIt");
  });

  it("lists, filters and clears history", async () => {
    const user = userEvent.setup();
    const a = makeJob({ id: "job_aaaaaaaa", ticketNumber: 1, status: "failed" });
    const b = makeJob({ id: "job_bbbbbbbb", ticketNumber: 2, status: "processing", createdAt: new Date().toISOString() });
    useDownloads.setState({ jobs: { [a.id]: a, [b.id]: b }, order: [b.id, a.id] });
    wrap(<HistoryView />);
    expect(screen.getAllByTestId("ticket")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /In progress/ }));
    // The filtered-out ticket leaves through its exit animation.
    await vi.waitFor(() => expect(screen.getAllByTestId("ticket")).toHaveLength(1));
    expect(screen.getByTestId("ticket")).toHaveTextContent("No. 0002");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(200, { ok: true }));
    await user.click(screen.getByTestId("clear-history"));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("permanently deletes");
    await user.click(screen.getByTestId("confirm-clear"));
    await vi.waitFor(() => expect(useDownloads.getState().order).toEqual([]));
    expect(fetchSpy).toHaveBeenCalledWith("/api/downloads", expect.objectContaining({ method: "DELETE" }));
  });
});

describe("ThemeToggle", () => {
  it("switches theme and persists the choice", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider attribute="class" defaultTheme="light" storageKey="downit-theme">
        <ThemeToggle />
      </ThemeProvider>,
    );
    await user.click(screen.getByTestId("theme-toggle"));
    await user.click(await screen.findByTestId("theme-dark"));
    await vi.waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    expect(localStorage.getItem("downit-theme")).toBe("dark");

    await user.click(screen.getByTestId("theme-toggle"));
    await user.click(await screen.findByTestId("theme-light"));
    await vi.waitFor(() => expect(document.documentElement).not.toHaveClass("dark"));
    expect(localStorage.getItem("downit-theme")).toBe("light");
  });
});
