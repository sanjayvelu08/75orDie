"use client";

import type { InputHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-12 w-full rounded-xl border border-border bg-elevated px-4 text-sm text-foreground transition-colors placeholder:text-muted/70 focus:border-accent/60 focus:outline-none focus-visible:outline-none disabled:opacity-60",
        className
      )}
      {...props}
    />
  );
}
