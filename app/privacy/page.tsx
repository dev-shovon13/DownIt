import type { Metadata } from "next";
import { ProsePage } from "@/components/layout/prose-page";
import { getConfig } from "@/lib/config";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What DownIt stores, for how long, and who can see it.",
};

function plural(n: number, unit: string) {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export default function PrivacyPage() {
  const { fileTtlMinutes, historyRetentionDays, analysisTtlMinutes } = getConfig();
  const fileTtl = fileTtlMinutes % 60 === 0 ? plural(fileTtlMinutes / 60, "hour") : plural(fileTtlMinutes, "minute");

  return (
    <ProsePage title="Privacy" lead="DownIt has no accounts and keeps as little as it can, for as short a time as it can.">
      <section>
        <h2>The browser cookie</h2>
        <p>
          The first time you analyze a link, DownIt sets one cookie: a random, signed identifier. It isn&apos;t linked to
          your name, email or any account. It is used only to keep your history and files separate from everyone
          else&apos;s, and it expires after {plural(historyRetentionDays, "day")}. Other browsers and devices can&apos;t see
          your history.
        </p>
      </section>
      <section>
        <h2>What is stored on the server</h2>
        <ul>
          <li>
            <strong>Analyses:</strong> the video&apos;s public details (title, channel, thumbnail address, available formats),
            kept for {plural(analysisTtlMinutes, "minute")}.
          </li>
          <li>
            <strong>Tickets:</strong> the link, title, chosen format, status and timestamps, kept for{" "}
            {plural(historyRetentionDays, "day")} or until you remove them.
          </li>
          <li>
            <strong>Files:</strong> prepared files are stored temporarily and deleted automatically {fileTtl} after they
            become ready, or immediately when you remove the ticket or clear your history.
          </li>
          <li>
            <strong>Technical logs:</strong> the server may record errors and request metadata such as IP addresses for
            security and rate limiting.
          </li>
        </ul>
        <p>Media is never kept permanently and is never used for anything other than delivering it to you.</p>
      </section>
      <section>
        <h2>Third parties</h2>
        <p>
          To analyze a link and prepare files, the server contacts the platform (YouTube or Facebook) directly, without
          your cookies or account. Thumbnails
          are loaded by your browser directly from the platform&apos;s image servers, which can see your IP address, as
          when you visit the platform. DownIt uses no advertising or analytics trackers.
        </p>
      </section>
      <section>
        <h2>Your controls</h2>
        <ul>
          <li>Remove a single ticket, or clear all history, from the History page. Associated files are deleted at once.</li>
          <li>Clearing this site&apos;s cookies disconnects you from your history, which then expires on schedule.</li>
          <li>Your theme preference is stored only in your browser&apos;s local storage.</li>
        </ul>
      </section>
    </ProsePage>
  );
}
