"use client";

import { usePathname } from "next/navigation";

import { SpiderWeb } from "@/components/brand/spider-web";
import { useApp } from "@/hooks/use-app";
import { cn } from "@/lib/utils";

type Corner = "tl" | "tr" | "bl" | "br";

interface Placement {
  corner: Corner;
  size: number;
  opacity: number;
}

const POSITION_CLASSES: Record<Corner, string> = {
  tl: "-left-24 -top-24",
  tr: "-right-24 -top-24 -scale-x-100",
  bl: "-left-24 -bottom-24 -scale-y-100",
  br: "-right-24 -bottom-24 -scale-100",
};

/** Each screen gets its own placement so the webs feel part of the layout. */
const DECOR: Record<string, Placement[]> = {
  "/": [
    { corner: "tr", size: 360, opacity: 0.09 },
    { corner: "bl", size: 240, opacity: 0.07 },
  ],
  "/attendance": [
    { corner: "tl", size: 280, opacity: 0.08 },
    { corner: "br", size: 220, opacity: 0.06 },
  ],
  "/calendar": [
    { corner: "bl", size: 320, opacity: 0.08 },
    { corner: "tr", size: 200, opacity: 0.06 },
  ],
  "/profile": [
    { corner: "tr", size: 260, opacity: 0.08 },
    { corner: "bl", size: 300, opacity: 0.07 },
  ],
};

export function ThemeDecor() {
  const { preferences } = useApp();
  const pathname = usePathname();

  if (preferences.theme !== "spiderman") return null;

  const placements = DECOR[pathname] ?? DECOR["/"];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {placements.map((placement, index) => (
        <SpiderWeb
          key={`${placement.corner}-${index}`}
          className={cn("absolute text-accent", POSITION_CLASSES[placement.corner])}
          style={{
            width: placement.size,
            height: placement.size,
            opacity: placement.opacity,
          }}
        />
      ))}
    </div>
  );
}
