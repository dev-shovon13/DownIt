import type { Metadata } from "next";
import Link from "next/link";
import { ProsePage } from "@/components/layout/prose-page";

export const metadata: Metadata = {
  title: "About",
  description: "What DownIt is, how it works, and what it deliberately won't do.",
};

export default function AboutPage() {
  return (
    <ProsePage
      title="About DownIt"
      lead="A small, honest utility for getting back video, audio and caption files you own or are allowed to use."
    >
      <section>
        <h2>How it works</h2>
        <p>
          Paste a YouTube or Facebook link. DownIt reads the video&apos;s details and lists only the formats that can
          actually be retrieved. When you choose one, it issues a
          numbered <strong>claim ticket</strong> and prepares the file in the background. When it&apos;s ready, the
          download starts by itself, and the ticket keeps a Download button for as long as the file is kept. Files are
          kept for a limited time and then deleted automatically.
        </p>
      </section>
      <section>
        <h2>What&apos;s available, per platform</h2>
        <ul>
          <li>
            <strong>YouTube:</strong> title, channel, thumbnail and duration, plus video (MP4 up to the highest quality
            offered), audio (M4A, Opus, MP3) and caption files when the server has its YouTube extractor enabled.
            YouTube&apos;s official API doesn&apos;t provide media files, so these come from YouTube&apos;s public player
            data, the same way your browser plays the video. YouTube&apos;s terms don&apos;t allow that, so only use it
            for videos you own or have permission to download.
          </li>
          <li>
            <strong>Facebook:</strong> public videos and Reels, read the way a signed-out visitor sees them; or, when
            the server has a connected Facebook account, videos that account is permitted to read, such as videos on a
            Page it manages. Private and friends-only videos aren&apos;t available.
          </li>
        </ul>
      </section>
      <section>
        <h2>What DownIt won&apos;t do</h2>
        <ul>
          <li>Bypass DRM, sign-in, age checks, region locks or privacy settings.</li>
          <li>Open private or restricted videos.</li>
          <li>Sign in on your behalf, use your cookies, or get around a platform&apos;s rate limits.</li>
          <li>Pretend a format exists, or that a download worked, when it didn&apos;t.</li>
        </ul>
        <p>When something isn&apos;t available, DownIt tells you why instead of working around it.</p>
      </section>
      <section>
        <h2>More</h2>
        <p>
          Read the <Link href="/privacy">privacy policy</Link> and <Link href="/terms">terms of use</Link>.
        </p>
      </section>
    </ProsePage>
  );
}
