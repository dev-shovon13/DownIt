import type { Metadata } from "next";
import { HistoryView } from "@/components/history/history-view";

export const metadata: Metadata = {
  title: "History",
  description: "Your previous DownIt download tickets and available files.",
};

export default function HistoryPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-10 pb-16 sm:px-6 sm:pt-14">
      <HistoryView />
    </div>
  );
}
