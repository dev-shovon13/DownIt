import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/*
 * Link preview card (Open Graph, and Twitter/X through its og:image fallback).
 * Built at compile time. Colours are the light theme's oklch tokens from
 * app/globals.css converted to hex, because the renderer doesn't take oklch.
 */

export const alt = "DownIt: your media, your way. Video, audio and caption downloads from YouTube and Facebook links.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const c = {
  paper: "#f9f9fc",
  surface: "#ffffff",
  ink: "#13131a",
  graphite: "#5f5f69",
  violet: "#573bc3",
  violetFg: "#fbfbfe",
  violetWash: "#efeeff",
  border: "#e1e1e6",
  perforation: "#c3c3ca",
  success: "#007e46",
};

const fontDir = join(process.cwd(), "assets/fonts");
const [geistRegular, geistSemiBold, geistMono] = await Promise.all([
  readFile(join(fontDir, "Geist-Regular.ttf")),
  readFile(join(fontDir, "Geist-SemiBold.ttf")),
  readFile(join(fontDir, "GeistMono-Medium.ttf")),
]);

const mono = { fontFamily: "Geist Mono", fontSize: 18, letterSpacing: "0.08em", color: c.graphite } as const;

function LogoMark({ size: s }: { size: number }) {
  return (
    <svg width={s} height={s} viewBox="0 0 28 28">
      <path
        d="M7 3h14a4 4 0 0 1 4 4v5.2a2.8 2.8 0 0 0 0 5.6V21a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-3.2a2.8 2.8 0 0 0 0-5.6V7a4 4 0 0 1 4-4Z"
        fill={c.violet}
      />
      <path
        d="M14 8.5v9m0 0-3.6-3.6M14 17.5l3.6-3.6M10 21h8"
        fill="none"
        stroke={c.violetFg}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The claim ticket, the brand's signature object, in its "ready" state. */
function Ticket() {
  const notch = 15;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 372,
        background: c.surface,
        border: `1.5px solid ${c.border}`,
        borderRadius: 22,
        overflow: "hidden",
        boxShadow: "0 2px 4px rgba(40, 34, 64, 0.06), 0 28px 60px -24px rgba(52, 38, 110, 0.28)",
      }}
    >
      {/* Body */}
      <div style={{ display: "flex", flexDirection: "column", padding: "28px 30px 26px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ ...mono, color: c.ink }}>No. 0042</span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 9, height: 9, borderRadius: 9, background: c.success }} />
            <span style={mono}>READY</span>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginTop: 20,
            height: 176,
            borderRadius: 12,
            background: c.violetWash,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 64,
              height: 64,
              borderRadius: 64,
              background: c.surface,
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24">
              <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z" fill={c.violet} />
            </svg>
          </div>
        </div>
        <span style={{ ...mono, marginTop: 18 }}>MP4 · 1080P · WITH AUDIO</span>
      </div>

      {/* Perforated seam with two punched notches */}
      <div style={{ display: "flex", position: "relative", height: 2, alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", gap: 7 }}>
          {Array.from({ length: 27 }, (_, i) => (
            <div key={i} style={{ width: 4, height: 2, borderRadius: 2, background: c.perforation }} />
          ))}
        </div>
        {(["left", "right"] as const).map((side) => (
          <div
            key={side}
            style={{
              position: "absolute",
              [side]: -1.5,
              top: 1 - notch,
              width: notch,
              height: notch * 2,
              background: c.paper,
              border: `1.5px solid ${c.border}`,
              [side === "left" ? "borderLeft" : "borderRight"]: "none",
              ...(side === "left"
                ? { borderTopRightRadius: notch, borderBottomRightRadius: notch }
                : { borderTopLeftRadius: notch, borderBottomLeftRadius: notch }),
            }}
          />
        ))}
      </div>

      {/* Stub */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "24px 30px 28px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ ...mono, fontSize: 15 }}>VALID FOR</span>
          <span style={{ ...mono, color: c.ink }}>60 MIN</span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            height: 52,
            padding: "0 22px",
            borderRadius: 14,
            background: c.violet,
            color: c.violetFg,
            fontSize: 21,
            fontWeight: 600,
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24">
            <path
              d="M12 4v12m0 0-5-5m5 5 5-5M5 20h14"
              fill="none"
              stroke={c.violetFg}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Download
        </div>
      </div>
    </div>
  );
}

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          padding: "64px 80px",
          alignItems: "center",
          justifyContent: "space-between",
          background: c.paper,
          backgroundImage: "radial-gradient(ellipse 900px 520px at 78% 50%, rgba(87, 59, 195, 0.09), rgba(87, 59, 195, 0))",
          fontFamily: "Geist",
          color: c.ink,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", height: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <LogoMark size={48} />
            <div style={{ display: "flex", fontSize: 38, fontWeight: 600, letterSpacing: -0.8 }}>
              <span>Down</span>
              <span style={{ marginLeft: -2, color: c.violet }}>It</span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                fontSize: 100,
                fontWeight: 600,
                lineHeight: 1.04,
                letterSpacing: -3.5,
              }}
            >
              <span>Your media.</span>
              <span style={{ color: c.violet }}>Your way.</span>
            </div>
            <span style={{ marginTop: 26, maxWidth: 580, fontSize: 28, lineHeight: 1.45, color: c.graphite }}>
              Video, audio and captions from your YouTube and Facebook links.
            </span>
          </div>

          <span style={{ ...mono, fontSize: 19 }}>VIDEO · AUDIO · CAPTIONS</span>
        </div>

        <Ticket />
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Geist", data: geistRegular, weight: 400, style: "normal" },
        { name: "Geist", data: geistSemiBold, weight: 600, style: "normal" },
        { name: "Geist Mono", data: geistMono, weight: 500, style: "normal" },
      ],
    },
  );
}
