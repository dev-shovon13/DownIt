import type { Metadata } from "next";
import { ProsePage } from "@/components/layout/prose-page";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "The rules for using DownIt.",
};

export default function TermsPage() {
  return (
    <ProsePage title="Terms of use" lead="Short version: only download what you have the right to download.">
      <section>
        <h2>Your responsibility</h2>
        <p>
          You may use DownIt only for media you own, media you have the rights holder&apos;s permission to download, or
          media that is otherwise lawfully available for downloading. You are responsible for complying with copyright
          law, the platform&apos;s terms of service, and any license attached to the content.
        </p>
      </section>
      <section>
        <h2>Acceptable use</h2>
        <ul>
          <li>Don&apos;t use DownIt to infringe copyright or other rights.</li>
          <li>Don&apos;t try to access private, restricted or protected content through DownIt.</li>
          <li>Don&apos;t try to circumvent DownIt&apos;s own limits, security controls or rate limits.</li>
          <li>Don&apos;t use automated tools to send large volumes of requests.</li>
        </ul>
      </section>
      <section>
        <h2>Platform integrations</h2>
        <p>
          DownIt uses platform interfaces and, for YouTube files and public Facebook videos, the platform&apos;s public page and player data. Which formats are
          available depends on what the platform serves to anonymous visitors and on the server&apos;s configuration.
          Downloading may be restricted by the platform&apos;s own terms: you are responsible for only downloading
          content you own or are authorized to use. Availability can change at any time when
          a platform changes its rules.
        </p>
      </section>
      <section>
        <h2>Temporary files</h2>
        <p>
          Prepared files are temporary and are deleted automatically. Keep your own copy: DownIt is not a storage
          service.
        </p>
      </section>
      <section>
        <h2>No warranty</h2>
        <p>
          DownIt is provided as is, without warranties of any kind. To the extent permitted by law, its operators are not
          liable for any loss arising from its use or from content downloaded with it.
        </p>
      </section>
    </ProsePage>
  );
}
