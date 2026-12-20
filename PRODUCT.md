# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router) + TypeScript, Tailwind CSS, shadcn/ui, Motion, Lucide, React Hook Form + Zod, Sonner, Zustand. Pinned by the brief. Self-hosted Node deployment: Next.js server plus a separate worker process; SQLite job store and local temp-disk file storage behind swappable interfaces (Redis/S3 later).

## Users

Creators, owners and small teams who need to get back video, audio and caption files for media they uploaded or are authorized to use, from YouTube and Facebook links. They arrive with a link already copied and want the file with as few steps as possible.

## Product Purpose

DownIt takes a YouTube or Facebook link, reads the real metadata (official endpoints, plus yt-dlp for YouTube files), shows exactly which video, audio and caption files are obtainable, and produces them through a background job with a secure, expiring download link. Success: paste → analyze → download in under a minute, with zero invented data and honest explanations when something is not available.

## Positioning

An honest media utility: it shows only formats that are actually obtainable through authorized routes and explains platform limits plainly, instead of pretending everything is downloadable.

## Operating Context

- Paste a link (often from clipboard), analyze, pick a tab (Video / Audio / Captions), start a job, wait for it, download.
- Return later to /history to re-download files that have not expired.
- Used on desktop and phones.

## Capabilities and Constraints

- YouTube: metadata via oEmbed / YouTube Data API v3 (API key); caption track listing via Data API; caption files only with the owner's OAuth token. Video/audio/caption files are not available through official APIs. Since 2026-12-20, at the owner's request, they come from yt-dlp (public player data, against YouTube's ToS; operator opt-out with YTDLP_ENABLED=0). An HTTP "authorized processor" slot takes precedence when configured.
- Facebook: Graph API with an access token; video files only for videos the token can access. Without a token, public videos are read with yt-dlp (decided 2026-12-20 at the owner's request, same guardrails as YouTube).
- No DRM bypass, no sign-in or cookies, no private/restricted/age-gated content, no geo-bypass, no rate-limit evasion. YouTube files use yt-dlp extraction (see above); everything else uses official APIs.
- Jobs: queued → processing → ready | failed; ready files expire. No invented progress.
- History: server-side, scoped per browser through an anonymous signed cookie; auto-expiry; no accounts.
- Missing provider credentials must be explained, never faked.

## Brand Commitments

- Name: DownIt.
- Brief-pinned: minimal, modern, premium SaaS; off-white light theme and deep charcoal dark theme; deep violet/indigo primary (soft violet in dark); Geist or Inter; subtle gradients, soft shadows, restrained rounding; both themes with remembered preference.
- Suggested hero copy: "Your media. Your way." / "Download videos, audio, and captions from supported platforms in one simple place."

## Evidence on Hand

None. No customers, testimonials, usage numbers or partnerships exist; do not fabricate any.

## Product Principles

1. Never pretend: no fake metadata, formats, progress or successes.
2. The input is the product: the downloader is visible and usable on first load.
3. Explain limits in plain language with the next useful action.
4. Privacy by default: temporary files, expiring links, per-browser isolation.

## Accessibility & Inclusion

WCAG 2.2 AA contrast, full keyboard operation, visible focus, screen-reader labels, respects prefers-reduced-motion.
