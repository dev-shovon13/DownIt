/** Toast icon for an automatic download: the arrow drops into the tray a few times. */
export function DownloadingIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-primary"
      aria-hidden
      data-testid="downloading-icon"
    >
      <g className="dl-arrow">
        <path d="M12 3v12" />
        <path d="m17 10-5 5-5-5" />
      </g>
      <path className="dl-tray" d="M5 20h14" />
    </svg>
  );
}
