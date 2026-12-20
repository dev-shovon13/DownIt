// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UrlForm } from "@/components/downloader/url-form";

function setup(props: Partial<React.ComponentProps<typeof UrlForm>> = {}) {
  const onAnalyze = vi.fn();
  const onClear = vi.fn();
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <UrlForm onAnalyze={onAnalyze} onClear={onClear} {...props} />
    </TooltipProvider>,
  );
  return { user, onAnalyze, onClear, input: screen.getByTestId("url-input") as HTMLInputElement };
}

describe("UrlForm", () => {
  it("renders the prominent input, placeholder and supported platforms", () => {
    const { input } = setup();
    expect(input).toHaveAttribute("placeholder", "Paste your YouTube or Facebook link here…");
    expect(screen.getByLabelText("Video link")).toBe(input);
    expect(screen.getByTestId("platform-indicators")).toHaveTextContent(/YouTube/);
    expect(screen.getByTestId("platform-indicators")).toHaveTextContent(/Facebook/);
  });

  it("disables Analyze Video while empty", async () => {
    const { user, input } = setup();
    const button = screen.getByRole("button", { name: /Analyze Video/ });
    expect(button).toBeDisabled();
    await user.type(input, "x");
    expect(button).toBeEnabled();
  });

  it("submits a valid link with Enter", async () => {
    const { user, input, onAnalyze } = setup();
    await user.type(input, "https://youtu.be/dQw4w9WgXcQ{Enter}");
    expect(onAnalyze).toHaveBeenCalledWith("https://youtu.be/dQw4w9WgXcQ");
  });

  it("highlights the detected platform", async () => {
    const { user, input } = setup();
    await user.type(input, "https://www.facebook.com/watch/?v=123456789");
    const fb = screen.getByText("Facebook").closest("span");
    expect(fb).toHaveAttribute("data-active", "true");
  });

  it("shows useful validation errors and does not submit", async () => {
    const { user, input, onAnalyze } = setup();
    await user.type(input, "https://vimeo.com/123");
    await user.click(screen.getByTestId("analyze-button"));
    expect(await screen.findByTestId("url-error")).toHaveTextContent("YouTube and Facebook video links only");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(onAnalyze).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, "https://www.youtube.com/playlist?list=PL1");
    expect(await screen.findByTestId("url-error")).toHaveTextContent(/Playlists/);
  });

  it("clears the input", async () => {
    const { user, input, onClear } = setup();
    await user.type(input, "https://youtu.be/dQw4w9WgXcQ");
    await user.click(screen.getByTestId("clear-button"));
    expect(input).toHaveValue("");
    expect(onClear).toHaveBeenCalled();
    expect(input).toHaveFocus();
  });

  it("pastes from the clipboard and analyzes valid links", async () => {
    const { user, onAnalyze, input } = setup();
    const readText = vi.fn().mockResolvedValue(" https://youtu.be/dQw4w9WgXcQ ");
    Object.defineProperty(navigator, "clipboard", { value: { readText }, configurable: true });
    await user.click(screen.getByTestId("paste-button"));
    expect(input).toHaveValue("https://youtu.be/dQw4w9WgXcQ");
    await vi.waitFor(() => expect(onAnalyze).toHaveBeenCalledWith("https://youtu.be/dQw4w9WgXcQ"));
  });

  it("explains blocked clipboard access", async () => {
    const { user } = setup();
    Object.defineProperty(navigator, "clipboard", { value: { readText: vi.fn().mockRejectedValue(new Error("denied")) }, configurable: true });
    await user.click(screen.getByTestId("paste-button"));
    expect(await screen.findByTestId("url-error")).toHaveTextContent(/Clipboard access was blocked/);
  });

  it("shows the loading state", () => {
    setup({ busy: true, defaultUrl: "https://youtu.be/dQw4w9WgXcQ" });
    const button = screen.getByTestId("analyze-button");
    expect(button).toHaveTextContent("Analyzing…");
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
  });
});
