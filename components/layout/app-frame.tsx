"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { AppHeader } from "@/components/layout/header";
import { BottomNav } from "@/components/layout/bottom-nav";
import { SyncConflictBanner } from "@/components/layout/sync-status";
import { ThemeDecor } from "@/components/layout/theme-decor";
import { LocalMigrationPrompt } from "@/components/migration/local-migration-prompt";
import { Onboarding } from "@/components/onboarding/onboarding";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useApp } from "@/hooks/use-app";
import { useAuth } from "@/lib/auth-hooks";

export function AppFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { ready, dataLoaded, dataLoading, dataError, refreshAppData } = useApp();
  const { status } = useAuth();
  const [slowLoad, setSlowLoad] = useState(false);

  // Never leave the user on an endless spinner: after a slow round trip show the
  // error card with an explicit retry action.
  useEffect(() => {
    if (dataLoaded || dataError) {
      setSlowLoad(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoad(true), 20_000);
    return () => window.clearTimeout(timer);
  }, [dataLoaded, dataError, dataLoading]);

  if (pathname === "/reset-password") {
    return (
      <div className="relative">
        <ThemeDecor />
        <div className="relative z-10">{children}</div>
      </div>
    );
  }

  if (!ready || status === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <span className="h-1.5 w-10 animate-pulse rounded-full bg-accent" />
      </div>
    );
  }

  if (status !== "authenticated") {
    return (
      <div className="relative">
        <ThemeDecor />
        <div className="relative z-10">
          <Onboarding />
        </div>
      </div>
    );
  }

  if (!dataLoaded) {
    if ((dataError && !dataLoading) || slowLoad) {
      return (
        <div className="relative flex min-h-dvh items-center justify-center px-5">
          <ThemeDecor />
          <Card className="relative z-10 w-full max-w-sm space-y-3 p-5 text-center">
            <h1 className="text-sm font-semibold text-foreground">
              Unable to load your data
            </h1>
            <p className="text-xs leading-relaxed text-danger">
              {dataError ??
                "Loading is taking longer than expected. Your data is safe — try again."}
            </p>
            <Button size="sm" onClick={() => void refreshAppData()}>
              Retry
            </Button>
          </Card>
        </div>
      );
    }

    return (
      <div className="flex min-h-dvh items-center justify-center">
        <span className="h-1.5 w-10 animate-pulse rounded-full bg-accent" />
      </div>
    );
  }

  return (
    <div className="relative min-h-dvh">
      <ThemeDecor />
      <AppHeader />
      <main className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 sm:pt-6">
        <SyncConflictBanner />
        {children}
      </main>
      <LocalMigrationPrompt />
      <BottomNav />
    </div>
  );
}
