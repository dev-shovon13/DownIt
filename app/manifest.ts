import type { MetadataRoute } from "next";

/** Installable web app: opens full-screen from the home screen, like a native app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "DownIt",
    short_name: "DownIt",
    description: "Download videos, audio, and captions from supported platforms in one simple place.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fafafb",
    theme_color: "#fafafb",
    categories: ["utilities", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
