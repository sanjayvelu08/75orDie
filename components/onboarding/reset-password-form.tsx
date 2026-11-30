"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { LogoMark, LogoWordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/lib/auth-hooks";

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const { resetPassword, pending, error, clearError } = useAuth();

  const token = searchParams.get("token") ?? "";
  const urlError = searchParams.get("error");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [done, setDone] = useState(false);

  const tokenMissingOrInvalid = Boolean(urlError) || !token;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ok = await resetPassword(token, password, confirmPassword);
    if (ok) {
      setDone(true);
      toast("Password updated");
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 py-14">
      <div className="w-full max-w-[340px] animate-rise">
        <div className="mb-8 flex flex-col items-center">
          <LogoMark className="h-[76px] w-[76px]" />
          <LogoWordmark className="mt-5 text-[32px]" />
        </div>

        <h1 className="text-center text-sm font-semibold text-foreground">
          Set a new password
        </h1>

        {done ? (
          <div className="mt-4 space-y-4">
            <p className="rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-3 text-center text-xs leading-relaxed text-foreground">
              Your password has been updated. All previous sessions were signed out.
            </p>
            <Button size="lg" className="w-full" onClick={() => router.push("/")}>
              Continue to sign in
            </Button>
          </div>
        ) : tokenMissingOrInvalid ? (
          <div className="mt-4 space-y-4 text-center">
            <p className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-3 text-xs leading-relaxed text-danger">
              This password reset link is invalid or has expired. Request a new one from the
              sign-in screen.
            </p>
            <Link
              href="/"
              className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-border bg-elevated text-sm font-medium text-foreground transition-colors hover:border-accent/40"
            >
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3" noValidate>
            <Input
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                clearError();
              }}
              placeholder="New password (min. 8 characters)"
              aria-label="New password"
              autoComplete="new-password"
              autoFocus
              disabled={pending}
            />
            <Input
              type="password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                clearError();
              }}
              placeholder="Confirm new password"
              aria-label="Confirm new password"
              autoComplete="new-password"
              disabled={pending}
            />

            {error ? <p className="text-xs text-danger">{error}</p> : null}

            <Button type="submit" size="lg" className="mt-2 w-full" disabled={pending}>
              {pending ? "Updating..." : "Update password"}
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}
