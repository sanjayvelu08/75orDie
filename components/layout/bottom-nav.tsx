"use client";

import { CalendarDays, ClipboardCheck, Home, User, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const items: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "Home", icon: Home },
  { href: "/attendance", label: "Attendance", icon: ClipboardCheck },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/profile", label: "Profile", icon: User },
];

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-nav"
    >
      <div className="mx-auto grid w-full max-w-md grid-cols-4 px-3 pb-[max(0.375rem,env(safe-area-inset-bottom))] pt-1.5">
        {items.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "mx-auto flex h-11 w-14 items-center justify-center transition-colors duration-150",
                active
                  ? "nav-icon-active text-accent"
                  : "text-muted hover:text-foreground"
              )}
            >
              <Icon className="h-[21px] w-[21px]" strokeWidth={active ? 2.2 : 1.8} />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
