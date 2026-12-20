import type { SVGProps } from "react";
import type { Platform } from "@/types/media";
import { cn } from "@/lib/utils";

type IconProps = SVGProps<SVGSVGElement> & { title?: string };

export function YouTubeMark({ className, title, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-4", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} {...props}>
      {title ? <title>{title}</title> : null}
      <rect x="1.5" y="5" width="21" height="14" rx="4.25" fill="#FF0033" />
      <path d="M10 8.9v6.2l5.3-3.1z" fill="#fff" />
    </svg>
  );
}

export function FacebookMark({ className, title, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-4", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} {...props}>
      {title ? <title>{title}</title> : null}
      <circle cx="12" cy="12" r="10.5" fill="#0866FF" />
      <path
        d="M13.35 22.4v-7.3h2.42l.38-2.82h-2.8v-1.8c0-.82.23-1.37 1.4-1.37h1.5V6.6a20 20 0 0 0-2.18-.11c-2.16 0-3.64 1.32-3.64 3.74v2.05H8.08v2.82h2.45v7.3z"
        fill="#fff"
      />
    </svg>
  );
}

export function PlatformIcon({ platform, ...props }: IconProps & { platform: Platform }) {
  return platform === "youtube" ? <YouTubeMark {...props} /> : <FacebookMark {...props} />;
}
