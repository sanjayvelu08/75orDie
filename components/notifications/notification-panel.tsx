"use client";

import { Bell, BellRing } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useApp } from "@/hooks/use-app";
import { relativeTime } from "@/lib/date";
import { cn } from "@/lib/utils";

export function NotificationBell() {
  const { notifications, markAllNotificationsRead } = useApp();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((notification) => !notification.read).length;

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setOpen((value) => !value)}
        aria-label={
          unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"
        }
        aria-expanded={open}
        className={cn(
          "relative flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-foreground transition-colors hover:bg-elevated",
          open && "border-border bg-elevated"
        )}
      >
        {unreadCount > 0 ? (
          <BellRing className="h-[19px] w-[19px]" strokeWidth={1.9} />
        ) : (
          <Bell className="h-[19px] w-[19px]" strokeWidth={1.9} />
        )}
        {unreadCount > 0 ? (
          <span className="absolute bottom-1 right-1 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-nav" />
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(21rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl animate-scale-in">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <p className="text-sm font-semibold text-foreground">Notifications</p>
            {unreadCount > 0 ? (
              <button
                onClick={markAllNotificationsRead}
                className="text-xs font-medium text-accent transition-opacity hover:opacity-80"
              >
                Mark all read
              </button>
            ) : null}
          </div>

          <div className="thin-scrollbar max-h-[19rem] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto h-5 w-5 text-muted" strokeWidth={1.7} />
                <p className="mt-2 text-sm text-muted">No notifications</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {notifications.map((notification) => (
                  <li
                    key={notification.id}
                    className={cn(
                      "flex gap-2.5 px-4 py-3",
                      notification.read ? "opacity-70" : "bg-accent/[0.04]"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                        notification.read ? "bg-muted/50" : "bg-accent"
                      )}
                    />
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium leading-snug text-foreground">
                        {notification.title}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted">
                        {notification.message}
                      </p>
                      <p className="mt-1 text-[11px] text-muted/70">
                        {relativeTime(notification.createdAt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
