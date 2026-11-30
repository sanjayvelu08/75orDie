import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

/** Minimal corner spider web used as a subtle background accent. */
export function SpiderWeb({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 200 200"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn("h-40 w-40", className)}
      style={style}
    >
      <g strokeLinecap="round">
        <path d="M0 0 L200 0" />
        <path d="M0 0 L193 52" />
        <path d="M0 0 L173 100" />
        <path d="M0 0 L141 141" />
        <path d="M0 0 L100 173" />
        <path d="M0 0 L52 193" />
        <path d="M0 0 L0 200" />

        <path d="M40 0 Q29 29 0 40" opacity="0.7" />
        <path d="M70 0 Q50 50 0 70" opacity="0.85" />
        <path d="M120 0 Q86 86 0 120" opacity="0.7" />
        <path d="M170 0 Q122 122 0 170" opacity="0.55" />
      </g>
    </svg>
  );
}

/** Compact spider glyph for the theme picker. */
export function SpiderIcon({
  className,
  strokeWidth = 1.8,
}: {
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="8.4" r="1.9" />
      <ellipse cx="12" cy="14.6" rx="2.6" ry="3.7" />
      <path d="M9.7 12.4 5.8 10 3.6 6.8" />
      <path d="M14.3 12.4 18.2 10 20.4 6.8" />
      <path d="M9.4 14.6H4.6L2 12.4" />
      <path d="M14.6 14.6h4.8L22 12.4" />
      <path d="M9.7 16.9 5.9 19.2 3.9 21.8" />
      <path d="M14.3 16.9 18.1 19.2 20.1 21.8" />
    </svg>
  );
}
