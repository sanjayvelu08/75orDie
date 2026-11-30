"use client";

import { Monitor, Moon } from "lucide-react";
import type { ComponentType } from "react";

import { SpiderIcon } from "@/components/brand/spider-web";
import { Card } from "@/components/ui/card";
import { useApp } from "@/hooks/use-app";
import { cn } from "@/lib/utils";
import type { ThemePreference } from "@/types";

const options: {
  value: ThemePreference;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "spiderman", label: "Spider-Man", icon: SpiderIcon },
  { value: "system", label: "System", icon: Monitor },
];

export function ThemeSection() {
  const { preferences, setTheme } = useApp();

  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-foreground">Theme</h2>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {options.map((option) => {
          const active = preferences.theme === option.value;
          const Icon = option.icon;

          return (
            <button
              key={option.value}
              onClick={() => setTheme(option.value)}
              aria-pressed={active}
              className={cn(
                "flex h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border px-1 text-[11.5px] font-medium transition-colors",
                active
                  ? "border-accent/45 bg-accent/10 text-accent"
                  : "border-border bg-elevated text-muted hover:border-accent/25 hover:text-foreground"
              )}
            >
              <Icon className="h-[17px] w-[17px]" strokeWidth={active ? 2.1 : 1.8} />
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
