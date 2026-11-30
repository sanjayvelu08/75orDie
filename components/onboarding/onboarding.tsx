"use client";

import { useState, type FormEvent } from "react";

import { LogoMark, LogoWordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth-hooks";
import { cn } from "@/lib/utils";

type AuthMode = "login" | "register" | "forgot";

export function Onboarding() {
  const { register, login, requestPasswordReset, pending, error, clearError } = useAuth();

  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetSent, setResetSent] = useState(false);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setPassword("");
    setConfirmPassword("");
    setResetSent(false);
    clearError();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (mode === "register") {
      await register(email, password, confirmPassword);
      return;
    }

    if (mode === "forgot") {
      const ok = await requestPasswordReset(email);
      if (ok) setResetSent(true);
      return;
    }

    await login(email, password);
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 py-14">
      <div className="w-full max-w-[340px] animate-rise">
        <div className="mb-8 flex flex-col items-center">
          <LogoMark className="h-[76px] w-[76px]" />
          <LogoWordmark className="mt-5 text-[32px]" />
        </div>

        {mode !== "forgot" ? (
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-border bg-elevated p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => switchMode("login")}
              className={cn(
                "h-9 rounded-lg text-[13px] font-medium transition-colors",
                mode === "login"
                  ? "bg-card text-accent shadow-sm"
                  : "text-muted hover:text-foreground"
              )}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              onClick={() => switchMode("register")}
              className={cn(
                "h-9 rounded-lg text-[13px] font-medium transition-colors",
                mode === "register"
                  ? "bg-card text-accent shadow-sm"
                  : "text-muted hover:text-foreground"
              )}
            >
              Create account
            </button>
          </div>
        ) : (
          <div className="mb-4">
            <h1 className="text-center text-sm font-semibold text-foreground">
              Reset your password
            </h1>
            <p className="mt-1 text-center text-xs text-muted">
              Enter the email linked to your account.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <Input
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setResetSent(false);
              clearError();
            }}
            placeholder="Email address"
            aria-label="Email address"
            autoComplete="email"
            autoFocus
            disabled={pending}
          />

          {mode !== "forgot" ? (
            <Input
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                clearError();
              }}
              placeholder={mode === "register" ? "Password (min. 8 characters)" : "Password"}
              aria-label="Password"
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              disabled={pending}
            />
          ) : null}

          {mode === "register" ? (
            <Input
              type="password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                clearError();
              }}
              placeholder="Confirm password"
              aria-label="Confirm password"
              autoComplete="new-password"
              disabled={pending}
            />
          ) : null}

          {error ? <p className="text-xs text-danger">{error}</p> : null}

          {mode === "forgot" && resetSent ? (
            <p className="rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-2.5 text-xs leading-relaxed text-foreground">
              If an account exists for that email, a password reset link has been prepared.
            </p>
          ) : null}

          <Button type="submit" size="lg" className="mt-2 w-full" disabled={pending}>
            {pending
              ? "Please wait..."
              : mode === "register"
                ? "Create account"
                : mode === "forgot"
                  ? "Send reset link"
                  : "Sign in"}
          </Button>
        </form>

        <div className="mt-4 text-center">
          {mode === "login" ? (
            <button
              type="button"
              onClick={() => switchMode("forgot")}
              className="text-xs font-medium text-muted transition-colors hover:text-accent"
            >
              Forgot password?
            </button>
          ) : mode === "forgot" ? (
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="text-xs font-medium text-muted transition-colors hover:text-accent"
            >
              Back to sign in
            </button>
          ) : (
            <p className="text-[11.5px] text-muted">
              You can add your name and department in Profile after signing in.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
