# DownIt

Download video, audio and caption files from YouTube and Facebook links. DownIt is built for creators and rights holders getting back media they own or are authorized to use.

- **Facebook** goes through the official Graph API when `FACEBOOK_ACCESS_TOKEN` is set. Without one, **public** Facebook videos and Reels are read with yt-dlp, the same way as YouTube files and under the same Terms of Service caveat.
- **YouTube** metadata comes from official endpoints. Its video, audio and caption files come from **yt-dlp**, an open-source extractor that reads YouTube's public player data. YouTube's official API doesn't provide those files. Extracting them this way is **not permitted by YouTube's Terms of Service**, so the operator chooses whether to enable it (see [YouTube files via yt-dlp](#youtube-files-via-yt-dlp)).

DownIt never signs in, never uses cookies, and never bypasses DRM, privacy settings, age or region restrictions, or rate limits. When a file isn't available to an anonymous visitor, the app says why instead of working around it.

- **Web app:** Next.js 16 (App Router, Turbopack), TypeScript, Tailwind CSS v4, shadcn/ui, Motion, Zustand, React Hook Form + Zod, Sonner.
- **Backend:** Next.js Route Handlers, SQLite (built into Node), local temporary file storage, and a separate background worker process.
- **Tests:** Vitest + React Testing Library (unit, integration and component tests); Playwright (end-to-end, responsive, accessibility with axe-core, and visual tests).

---

## Contents

1. [Quick start](#quick-start)
2. [Environment variables](#environment-variables)
3. [Commands](#commands)
4. [Architecture](#architecture)
5. [Production deployment](#production-deployment)
6. [Background worker](#background-worker)
7. [Storage](#storage)
8. [Platform integrations](#platform-integrations)
9. [Known platform limitations](#known-platform-limitations)
10. [Security](#security)
11. [Mobile and installable app](#mobile-and-installable-app)
12. [Testing](#testing)

---

## Quick start

Requirements: **Node.js 22.13 or later** (Node 24 recommended; the app uses the built-in `node:sqlite` module).

```bash
npm install
cp .env.example .env.local
# Generate a session secret and paste it into SESSION_SECRET in .env.local:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

npm run dev:all        # Next.js dev server + background worker
# open http://localhost:3000
```

In development, `npm run dev` runs the job worker inside the web server, so downloads are processed without anything else running. `npm run dev:all` runs the separate worker process instead, as production does, and restarts it whenever the code changes (`npm run worker:dev`). When a file is ready, the browser tab that asked for it starts the download automatically; the ticket keeps a Download button until the file expires.

With no platform credentials configured, YouTube links still return real metadata (title, channel, thumbnail) through YouTube's public oEmbed endpoint. For YouTube **files**, install yt-dlp and FFmpeg on the machine that runs the web server and worker:

```bash
python -m pip install -U "yt-dlp[default]"   # or the standalone yt-dlp binary on PATH
# FFmpeg: winget install Gyan.FFmpeg  ·  brew install ffmpeg  ·  apt install ffmpeg
```

Both are detected automatically: yt-dlp as `yt-dlp` on PATH, then `python -m yt_dlp`; FFmpeg on PATH, then winget's install folder on Windows. A missing one is rechecked every minute, so there's no need to restart after installing. Without FFmpeg only the progressive MP4 (usually 360p) and native audio are offered. Anything that isn't available is reported with the reason. Nothing is faked.

---

## Environment variables

All variables are documented in [.env.example](.env.example).

| Variable | Default | Purpose |
|---|---|---|
| `SESSION_SECRET` | none, **required in production** | At least 32 characters. Signs the anonymous browser cookie and download links. In development, a secret is generated and kept in `DATA_DIR/.session-secret` if this is unset. |
| `DATA_DIR` | `.data` (`/tmp/downit` on Vercel) | SQLite database and temporary files. **The web server and the worker must share it.** |
| `DATABASE_URL` | none | Postgres connection string. Set: jobs and analyses live in Postgres instead of SQLite. Required on Vercel. |
| `BLOB_READ_WRITE_TOKEN` / `BLOB_STORE_ID` | none | Vercel Blob store. Set: files live in Blob instead of `STORAGE_DIR`. Required on Vercel. |
| `CRON_SECRET` | none | Vercel only: authorizes the daily cleanup cron. |
| `SITE_URL` | none | Public URL, for absolute link-preview image URLs (not needed on Vercel). |
| `STORAGE_DIR` | `DATA_DIR/files` | Where prepared files are kept until they expire. |
| `DOWNIT_EMBEDDED_WORKER` | on in development, off in production | `1` runs the worker inside the Next.js process (single-process hosting); `0` turns it off. |
| `FILE_TTL_MINUTES` | `60` | How long a prepared file can be downloaded before it is deleted. |
| `ANALYSIS_TTL_MINUTES` | `120` | How long an analysis can be used to create tickets. |
| `HISTORY_RETENTION_DAYS` | `7` | When history rows are purged. |
| `MAX_FILE_SIZE_MB` | `500` (`150` on Vercel) | Hard cap on any prepared file; larger downloads are aborted. |
| `REQUEST_TIMEOUT_MS` | `10000` | Timeout for metadata requests to platform APIs. |
| `DOWNLOAD_TIMEOUT_MS` | `600000` (`200000` on Vercel) | Timeout for a single file transfer. |
| `RATE_LIMIT_ANALYZE_PER_MIN` | `20` | Analyze requests per client per minute. |
| `RATE_LIMIT_DOWNLOADS_PER_MIN` | `10` | New tickets per client per minute. |
| `TRUST_PROXY` | `0` (`1` on Vercel) | `1` reads the client IP from `X-Forwarded-For`. Enable only behind a proxy that sets it. |
| `WORKER_POLL_MS` | `1500` | How often an idle worker checks for queued jobs. |
| `WORKER_CONCURRENCY` | `2` | Jobs processed in parallel per worker process. |
| `JOB_STALE_MINUTES` | `30` (`6` on Vercel) | A job held longer than this by a crashed worker is requeued. |
| `FFMPEG_PATH` | auto-detect | Enables merged YouTube qualities (720p and up), MP3 conversion, and Facebook audio. |
| `YTDLP_ENABLED` | `1` | `0` turns off YouTube file extraction through yt-dlp. |
| `YTDLP_PATH` | auto-detect | Explicit yt-dlp binary; otherwise `bin/yt-dlp` (bundled on Vercel), `yt-dlp` on PATH, then `python -m yt_dlp`. |
| `YOUTUBE_API_KEY` | none | YouTube Data API v3: duration, privacy, age and region status, caption track list. |
| `YOUTUBE_OAUTH_ACCESS_TOKEN` | none | The channel owner's OAuth token (`youtube.force-ssl`); enables caption file downloads for that channel's videos. |
| `FACEBOOK_ACCESS_TOKEN` | none | Graph API Page or user token that can read the videos you manage. |
| `FACEBOOK_GRAPH_VERSION` | `v23.0` | Graph API version. |
| `MEDIA_PROCESSOR_URL` / `MEDIA_PROCESSOR_TOKEN` | none | An authorized media service you are licensed to use; see [the processor contract](#authorized-media-processor-contract). |

Secrets are only read on the server. None of them, nor any internal path, reaches the browser.

---

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server (Turbopack). |
| `npm run worker` | Background worker (runs TypeScript through `tsx`). |
| `npm run dev:all` | Dev server and worker together. |
| `npm run build` | Production build. |
| `npm run start` | Production server (run `npm run worker` alongside it). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint. |
| `npm test` | Unit, integration and component tests (Vitest). |
| `npm run test:watch` | Vitest in watch mode. |
| `npm run test:coverage` | Vitest with a V8 coverage report in `coverage/`. |
| `npm run test:e2e` | Playwright: journeys, responsive, accessibility and visual tests. |
| `npm run test:e2e:ui` | Playwright UI mode. |
| `npm run test:e2e:update` | Re-record visual baselines after an intentional UI change. |

---

## Architecture

```
app/
  page.tsx, history/, about/, privacy/, terms/    pages
  template.tsx                                    screen transition between routes
  manifest.ts, icon.svg, favicon.ico, apple-icon.png
  api/analyze/route.ts           POST   validate a URL → metadata + available formats
  api/downloads/route.ts         GET    list this browser's tickets · POST create · DELETE clear
  api/downloads/[id]/route.ts    GET    status · POST retry · DELETE remove
  api/files/[id]/route.ts        GET    stream a ready file (owner cookie + signed, expiring token)
components/
  navigation/   header, phone tab bar, theme toggle
  downloader/   URL form, analysis states
  media/        media card, Video / Audio / Captions tabs, skeleton
  downloads/    claim ticket, job poller
  history/      history list and filters
  ui/           shadcn/ui primitives
lib/
  validators/   URL parsing and platform detection, API schemas (Zod)
  platforms/    provider adapters: youtube.ts, facebook.ts (isolated, replaceable)
  media/        format rules, captions (SRT ⇄ VTT), FFmpeg, authorized processor client
  jobs/         status machine, repository (SQLite), service, runner (worker loop)
  storage/      FileStorage interface + local disk implementation
  security/     SSRF-safe HTTP client, IP checks, signing, rate limits, origin checks
  db.ts         SQLite (WAL) shared by the web server and the worker
worker/index.ts the background worker entry point
```

**Request flow**

1. `POST /api/analyze` parses the URL against a strict host allowlist and hands it to that platform's adapter, which calls only official endpoints. The result is stored server-side, and the client receives the metadata, the formats that can really be retrieved, and the specific reason for anything that can't.
2. `POST /api/downloads` checks the chosen option against the stored analysis and creates a **job** (a "claim ticket"), status `queued`. An equivalent job that is already in progress or ready is reused.
3. The **worker** claims queued jobs atomically, fetches the file through the adapter or processor (with size, MIME and timeout checks), writes it to temporary storage, and marks it `ready` with an expiry time, or `failed` with a safe error code.
4. The browser polls `GET /api/downloads/[id]`. When the ticket is ready, it downloads through `GET /api/files/[id]?t=…`. The link is signed, expires, and only works with the cookie of the browser that created the job.
5. Cleanup marks expired jobs `expired`, deletes their files and any orphaned files, recovers jobs held by a crashed worker, and purges old history.

Job states: `queued → processing → ready → expired`, or `failed`. Failed jobs can be retried. No progress percentages are shown, because none are known.

---

## Production deployment

DownIt runs in two ways:

- **[Vercel](#vercel)** (serverless): jobs in Postgres, files in Vercel Blob, yt-dlp and FFmpeg bundled at build time.
- **Self-hosted** (VPS, bare metal or Docker): SQLite and files on local disk, with a separate worker process.

The code picks the mode from the environment: `VERCEL=1` means serverless, `DATABASE_URL` switches the job store to Postgres, and a Blob store (`BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`) switches file storage to Blob.

### Vercel

1. **Database.** In the project, open **Storage**, create a **Neon** (Postgres) database and connect it to the project. That sets `DATABASE_URL`. DownIt creates its tables on first use.
2. **File storage.** In **Storage**, create a **Blob** store with **public** access and connect it. That sets `BLOB_READ_WRITE_TOKEN` (or `BLOB_STORE_ID`).
3. **Secrets.** Under **Settings → Environment Variables**, add `SESSION_SECRET` (32+ random characters) and `CRON_SECRET` (any random string; Vercel sends it to the daily cleanup cron).
4. **Deploy.** `npm run build` runs `scripts/fetch-binaries.mjs` first, which downloads static Linux builds of yt-dlp (the latest release, checked against its SHA-256 sums) and FFmpeg into `bin/`. `next.config.ts` ships them with the analyze and download functions only.

How it behaves there:

- **Jobs** run in the function that queued them, right after the response (`after()` in `lib/jobs/dispatch.ts`), within the routes' `maxDuration` of 300 seconds. If a function dies mid-job, cleanup requeues the job after `JOB_STALE_MINUTES` (6 by default on Vercel), and the next status poll runs it.
- **Files** are uploaded to Blob under a random 128-bit folder. `/api/files/:id` still checks the owner cookie, the signed link and the expiry, then redirects to Blob, which serves the file under its real name. Files are deleted when they expire, by cleanup after requests and by the daily cron (`vercel.json`).
- **Limits:** `MAX_FILE_SIZE_MB` defaults to 150 and `DOWNLOAD_TIMEOUT_MS` to 200 000, because a job must download, convert and upload within the 300-second function limit, using /tmp (500 MB) as scratch space. Long or high-quality videos may hit these.
- **YouTube** often refuses requests from data-centre IP addresses ("Sign in to confirm you're not a bot"). DownIt never signs in, so some YouTube links fail there with that explanation. Facebook is usually unaffected.

### Self-hosted

Run two processes that share one data directory:

```bash
npm ci
npm run build
# process 1
NODE_ENV=production SESSION_SECRET=… DATA_DIR=/var/lib/downit npm run start -- -p 3000
# process 2
NODE_ENV=production SESSION_SECRET=… DATA_DIR=/var/lib/downit npm run worker
```

Checklist:

- Set **`SESSION_SECRET`** (32+ random characters). The server refuses to sign cookies without it in production.
- Put **`DATA_DIR`** on persistent, local disk that both processes can write to. SQLite in WAL mode must not be placed on a network file system.
- Serve over **HTTPS** behind a reverse proxy (nginx, Caddy). Set `TRUST_PROXY=1` only if that proxy sets `X-Forwarded-For`; rate limits use the client IP.
- Allow long responses on `/api/files/*` (large files stream through the app), and raise the proxy's body/timeout limits accordingly.
- Install **yt-dlp** and **FFmpeg** on every host that runs the web server or the worker if YouTube files should be available, and keep yt-dlp updated (`pip install -U "yt-dlp[default]"`): YouTube changes often, and old versions stop working.

### systemd example

```ini
# /etc/systemd/system/downit-web.service
[Service]
WorkingDirectory=/opt/downit
EnvironmentFile=/etc/downit.env
ExecStart=/usr/bin/npm run start -- -p 3000
Restart=always
User=downit

# /etc/systemd/system/downit-worker.service: identical, with
ExecStart=/usr/bin/npm run worker
```

### Docker

Use one image and two services (`npm run start` and `npm run worker`) that mount the same volume at `DATA_DIR`. For a single container, set `DOWNIT_EMBEDDED_WORKER=1` instead.

For serverless hosting, see [Vercel](#vercel).

---

## Background worker

`worker/index.ts` runs the job loop from `lib/jobs/runner.ts`:

- It claims jobs with an atomic `UPDATE … RETURNING`, so several worker processes can safely share one database. Scale with more processes or with `WORKER_CONCURRENCY`.
- It never keeps an HTTP request open. The web server only enqueues jobs, and the browser polls.
- On `SIGINT`/`SIGTERM` it stops claiming new jobs, finishes the ones in progress, and exits.
- It runs cleanup every minute: expires files past their time, deletes orphaned files, requeues stale jobs (`JOB_STALE_MINUTES`), and purges history (`HISTORY_RETENTION_DAYS`).

---

## Storage

- **Jobs and analyses:** SQLite at `DATA_DIR/downit.db` (WAL mode), or Postgres when `DATABASE_URL` is set (`lib/db.ts`; the same SQL runs on both). Each job belongs to an anonymous browser ID from a signed, HttpOnly cookie. Every read, retry, delete and download checks ownership.
- **Files:** `STORAGE_DIR`, or Vercel Blob when a Blob store is connected (`lib/storage/blob.ts`), named by random hex keys, never by user input. Paths are resolved and confined to the storage root. MIME types are checked against an allowlist before storing. Each file is written to a temporary name and moved into place only when complete and within the size limit.
- **Retention:** files last `FILE_TTL_MINUTES`. No media is ever stored permanently.

Both live behind interfaces (`FileStorage` in `lib/storage`, the `Sql` driver in `lib/db.ts`). Another store, such as S3, means implementing `FileStorage`; route handlers and the worker don't change.

---

## Platform integrations

Each platform is an adapter in `lib/platforms/` implementing `analyze()` and `produce()`, registered in `lib/platforms/index.ts`. Adapters call allowlisted hosts through the SSRF-safe client. Files that come from the media processor slot (yt-dlp or an HTTP service) are the exception.

### YouTube

| Feature | Needs |
|---|---|
| Title, channel, thumbnail | Nothing (public oEmbed). |
| Duration, privacy, age and region status, list of caption tracks | `YOUTUBE_API_KEY` ([Google Cloud console](https://console.cloud.google.com/apis/library/youtube.googleapis.com), YouTube Data API v3). |
| Caption file download (SRT/VTT) | `YOUTUBE_OAUTH_ACCESS_TOKEN` of the **channel owner** (`https://www.googleapis.com/auth/youtube.force-ssl`). YouTube only allows this for videos the account owns or edits. |
| Video, audio and caption files | [yt-dlp](#youtube-files-via-yt-dlp) (plus FFmpeg for merged qualities and MP3), or an [HTTP media processor](#authorized-media-processor-contract), which takes precedence. YouTube's official API does not provide them. |

### Facebook

| Feature | Needs |
|---|---|
| Metadata, video files (HD/SD as offered), caption files | `FACEBOOK_ACCESS_TOKEN`: a Page or user token that can read the video (for example a Page you manage), via the Graph API. |
| Audio (MP3/M4A) | The above plus FFmpeg (`FFMPEG_PATH` or on `PATH`). |
| **Without a token:** public videos and Reels (metadata, 360p–1080p video, M4A/MP3 audio, captions when present) | [yt-dlp](#youtube-files-via-yt-dlp), plus FFmpeg for the separate-stream qualities and MP3. Without FFmpeg, Facebook's ready-made HD/SD files are offered. Private, friends-only and sign-in-only videos are reported as not public. |

With a token, `fb.watch` and `facebook.com/share/…` links are resolved by following redirects, and every redirect hop is checked against the allowlist. Without one, yt-dlp follows the share link itself; the link it starts from has passed the same allowlist, and downloads afterwards use the numeric video id.

Vertical videos are named by their shorter side, so a 1080×1920 Reel is listed as 1080p. MP3 is offered only up to the source's own bitrate (128 kbps is always offered), because converting up doesn't add quality.

### YouTube files via yt-dlp

`lib/media/ytdlp.ts` implements the processor slot with the yt-dlp CLI:

- **Analysis** runs `yt-dlp --dump-single-json` and lists real formats only:
  - One MP4 option per quality. A progressive stream is used when one exists; otherwise the best H.264 video-only stream is merged with the best M4A audio.
  - WebM only for qualities with no MP4 (for example 2160p).
  - M4A and Opus audio, plus MP3 conversions.
  - Uploaded caption tracks, and the original-language auto-generated track.
  - Sizes are yt-dlp's figures.
- **Download** runs in the worker. yt-dlp writes into the storage scratch area, then the file is adopted into storage.
- **Guardrails:**
  - Always passes `--ignore-config`, `--no-playlist` and `--no-geo-bypass`, and never cookies, credentials or proxies, so private, members-only and age-gated videos fail with a clear message.
  - DRM-flagged and HLS formats are skipped.
  - The URL is rebuilt from the validated 11-character video id, and format ids must be ones the analysis listed.
  - Arguments are passed without a shell.
  - `--max-filesize` and timeouts apply.
- **Runtime:** yt-dlp 2025.11 and later needs a JavaScript runtime for YouTube, and DownIt passes the running Node binary (`--js-runtimes node:…`). Install `yt-dlp[default]` (or the standalone binary) so the bundled solver scripts are present.
- **Errors:** "Sign in to confirm you're not a bot" (common on datacenter IPs), HTTP 429, age, region and members-only gates are mapped to plain messages. DownIt does not work around them.

**Legal note:** downloading from YouTube this way is against YouTube's Terms of Service and may be restricted by law where you operate. It is meant for content you own or are authorized to use. Set `YTDLP_ENABLED=0` to run DownIt with official interfaces only.

### Authorized media processor contract

If you hold a license or agreement for a service that can provide media files, point `MEDIA_PROCESSOR_URL` at it, or at a small proxy in front of it. DownIt calls it with `Authorization: Bearer $MEDIA_PROCESSOR_TOKEN`:

```
POST {MEDIA_PROCESSOR_URL}/v1/formats
  { "platform": "youtube", "sourceId": "dQw4w9WgXcQ", "url": "https://…" }
→ 200 { "video": [{ "id": "137", "container": "mp4", "height": 1080, "fps": 30, "hasAudio": true, "sizeBytes": 123 }],
        "audio": [{ "id": "140", "container": "m4a", "bitrateKbps": 128, "sizeBytes": 456 }] }

POST {MEDIA_PROCESSOR_URL}/v1/files
  { "platform": "youtube", "sourceId": "…", "url": "…", "formatId": "137" }
→ 200 binary body, Content-Type video/mp4 | audio/mp4 | audio/mpeg | …
```

Responses are validated: unknown containers are rejected, MIME types must match the format, and size limits apply. The processor is an integration point only. You are responsible for ensuring that whatever you connect is authorized by the platform and the rights holders.

---

## Known platform limitations

- **YouTube files need yt-dlp** on the server; without it, YouTube links show metadata only. YouTube regularly breaks extractors. Keep yt-dlp current, and expect occasional "sign in to confirm you're not a bot" refusals on cloud/datacenter IPs. DownIt reports these and does not evade them.
- **YouTube without FFmpeg** offers only progressive MP4 (usually 360p) and native M4A/Opus audio.
- **YouTube caption files** come from yt-dlp. Through the official API alone they can only be downloaded for videos owned by the account behind `YOUTUBE_OAUTH_ACCESS_TOKEN`.
- **Facebook** with a token works only for videos the token is permitted to read. Without one, only public videos work, read anonymously through yt-dlp. Either way, private videos return a clear "private", "restricted" or "unavailable" message.
- **Private, deleted, age-restricted or region-locked** videos are reported as such and never retrieved.
- **Audio** formats need FFmpeg on the worker host.
- **Rate limiting** is in-memory and per-process. Behind several web processes, put a shared limiter (for example at the proxy) in front.
- **The privacy page** shows the configured retention values at build time; rebuild after changing them.
- **GSAP** is intentionally not used. Motion covers every animation in the app, and adding a second animation library would only grow the bundle.

---

## Security

- **URL handling:** strict allowlists for YouTube and Facebook hosts. No credentials in URLs, no unusual ports, `http(s)` only, length-capped, normalized. Playlists and channels are rejected with a helpful message.
- **SSRF protection:** every outbound request goes through `lib/security/safe-fetch.ts`.
  - Host allowlist per adapter.
  - DNS answers are checked inside the socket's `lookup`, so loopback, private, link-local, CGNAT, multicast, reserved and IPv4-mapped/NAT64/6to4 addresses are refused with no rebinding window.
  - Every redirect hop is revalidated.
  - Overall deadlines and byte caps apply.
  - The one exception is **yt-dlp**, which makes its own requests to YouTube and its media CDN. It is only ever given a `https://www.youtube.com/watch?v=<validated id>` URL built by the server, never user input. Run the worker in a network segment without access to internal services if that matters in your environment.
- **Ownership:** an HMAC-signed, HttpOnly, SameSite=Lax cookie scopes all jobs to one browser. File links carry a signed token bound to the job and its expiry.
- **Requests:** same-origin check on state-changing requests, a 16 KB JSON body cap, Zod validation, and per-client rate limits on analyze and download creation.
- **Files:** random storage keys, root-confined paths, sanitized `Content-Disposition` filenames, a MIME allowlist per format, a size cap while streaming, `X-Content-Type-Options: nosniff`, and a sandbox CSP on downloads.
- **Errors:** clients get stable codes and plain-language messages only. Stack traces, provider responses and paths stay in server logs.
- **Headers:** a security header set in `next.config.ts` (frame denial, referrer policy, permissions policy, and more).

---

## Mobile and installable app

Below 640px, DownIt switches to an app shell:

- A compact top app bar.
- A bottom tab bar (Download, History, About) with safe-area insets for notched phones.
- Boarding-pass tickets whose stub tears off along the bottom.
- Toasts that sit above the tab bar.
- An action-sheet style confirmation dialog.
- Screen transitions between routes.

`app/manifest.ts` makes it installable. "Add to Home Screen" opens it full-screen (`display: standalone`), with no browser chrome or rubber-band scrolling. Icons are `app/icon.svg` (follows light/dark), `app/favicon.ico` (16/32/48), `app/apple-icon.png`, and `public/icons/` (192, 512 and maskable 512).

---

## Testing

```bash
npm run typecheck && npm run lint
npm test                      # Vitest: unit + integration + component tests
npm run test:coverage
npx playwright install chromium   # first time only
npm run test:e2e              # builds, starts on :3100, runs every project
```

- **Unit tests** (`tests/unit`): URL parsing and platform detection, SSRF and IP rules, signing, rate limiting, filenames, formats, captions, the status machine, error mapping, and adapter mapping from mocked API responses.
- **Integration tests** (`tests/integration`): the job repository, service and runner against a temporary SQLite database and storage, plus the API route handlers end to end.
- **Component tests** (`tests/components`): the URL form, media card and tabs, tickets, history, empty, loading and error states, and the theme toggle.
- **End-to-end tests** (`tests/e2e`):
  - The required user journeys, against mocked API responses, so no live YouTube or Facebook access is needed.
  - Responsive checks at 375×812, 390×844, 768×1024, 1366×768 and 1920×1080.
  - axe-core in light and dark themes.
  - Visual baselines (`visual-desktop`, `visual-mobile`).

Visual baselines are platform-specific (fonts render differently per OS). Record them on the machine or CI image that compares them, with `npm run test:e2e:update`.

Features that need real credentials (YouTube API key or OAuth, Facebook token, a processor, FFmpeg) are covered with mocked provider responses. They are not exercised against live services in the standard suite.
