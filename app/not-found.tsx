import Link from "next/link";
import { Button } from "@/components/ui/button";
import { GhostTicket } from "@/components/downloads/ticket";

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-start justify-center gap-6 px-4 py-20">
      <GhostTicket className="w-full" />
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">This page doesn&apos;t exist</h1>
        <p className="text-sm text-muted-foreground">The link may be wrong, or the page may have moved.</p>
      </div>
      <Button asChild className="h-9 rounded-lg">
        <Link href="/">Back to DownIt</Link>
      </Button>
    </div>
  );
}
