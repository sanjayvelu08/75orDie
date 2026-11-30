"use client";

import { useCallback, useMemo, useState } from "react";

import { authClient } from "@/lib/auth-client";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/lib/validation/auth";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export type AuthStatus = "loading" | "authenticated" | "anonymous";

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const maybe = err as { message?: unknown; statusText?: unknown };
    if (typeof maybe.message === "string" && maybe.message.trim()) {
      return maybe.message;
    }
    if (typeof maybe.statusText === "string" && maybe.statusText.trim()) {
      return maybe.statusText;
    }
  }
  return fallback;
}

export function useAuth() {
  const sessionQuery = authClient.useSession();
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const sessionUser = sessionQuery.data?.user ?? null;
  const status: AuthStatus = sessionQuery.isPending
    ? "loading"
    : sessionUser
      ? "authenticated"
      : "anonymous";

  const user: AuthUser | null = sessionUser
    ? {
        id: sessionUser.id,
        email: sessionUser.email,
        name: sessionUser.name,
        emailVerified: sessionUser.emailVerified,
      }
    : null;

  const clearError = useCallback(() => setActionError(null), []);

  const register = useCallback(
    async (email: string, password: string, confirmPassword: string): Promise<boolean> => {
      setActionError(null);
      const parsed = registerSchema.safeParse({ email, password, confirmPassword });
      if (!parsed.success) {
        setActionError(parsed.error.issues[0]?.message ?? "Check your registration details.");
        return false;
      }

      setPending(true);
      try {
        const result = await authClient.signUp.email({
          email: parsed.data.email,
          password: parsed.data.password,
          name: "",
        });
        if (result.error) {
          setActionError(extractErrorMessage(result.error, "Could not create account."));
          return false;
        }
        await sessionQuery.refetch();
        return true;
      } catch {
        setActionError("Network error while creating your account.");
        return false;
      } finally {
        setPending(false);
      }
    },
    [sessionQuery]
  );

  const login = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setActionError(null);
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) {
        setActionError(parsed.error.issues[0]?.message ?? "Check your sign-in details.");
        return false;
      }

      setPending(true);
      try {
        const result = await authClient.signIn.email({
          email: parsed.data.email,
          password: parsed.data.password,
          rememberMe: true,
        });
        if (result.error) {
          setActionError(extractErrorMessage(result.error, "Invalid email or password."));
          return false;
        }
        await sessionQuery.refetch();
        return true;
      } catch {
        setActionError("Network error while signing in.");
        return false;
      } finally {
        setPending(false);
      }
    },
    [sessionQuery]
  );

  const requestPasswordReset = useCallback(async (email: string): Promise<boolean> => {
    setActionError(null);
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setActionError(parsed.error.issues[0]?.message ?? "Enter a valid email address.");
      return false;
    }

    setPending(true);
    try {
      const result = await authClient.requestPasswordReset({
        email: parsed.data.email,
        redirectTo: "/reset-password",
      });
      if (result.error) {
        setActionError(
          extractErrorMessage(result.error, "Unable to process password reset request.")
        );
        return false;
      }
      return true;
    } catch {
      setActionError("Network error while requesting password reset.");
      return false;
    } finally {
      setPending(false);
    }
  }, []);

  const resetPassword = useCallback(
    async (token: string, password: string, confirmPassword: string): Promise<boolean> => {
      setActionError(null);
      if (!token.trim()) {
        setActionError("This password reset link is missing or invalid.");
        return false;
      }
      const parsed = resetPasswordSchema.safeParse({ password, confirmPassword });
      if (!parsed.success) {
        setActionError(parsed.error.issues[0]?.message ?? "Check your new password.");
        return false;
      }

      setPending(true);
      try {
        const result = await authClient.resetPassword({
          newPassword: parsed.data.password,
          token,
        });
        if (result.error) {
          setActionError(
            extractErrorMessage(result.error, "Reset link is invalid or has expired.")
          );
          return false;
        }
        return true;
      } catch {
        setActionError("Network error while resetting password.");
        return false;
      } finally {
        setPending(false);
      }
    },
    []
  );

  const logout = useCallback(async (): Promise<boolean> => {
    setActionError(null);
    setPending(true);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setActionError(extractErrorMessage(result.error, "Failed to sign out."));
        return false;
      }
      await sessionQuery.refetch();
      return true;
    } catch {
      setActionError("Network error while signing out.");
      return false;
    } finally {
      setPending(false);
    }
  }, [sessionQuery]);

  return useMemo(
    () => ({
      status,
      user,
      pending,
      error: actionError,
      clearError,
      register,
      login,
      logout,
      requestPasswordReset,
      resetPassword,
      refetchSession: sessionQuery.refetch,
    }),
    [
      status,
      user,
      pending,
      actionError,
      clearError,
      register,
      login,
      logout,
      requestPasswordReset,
      resetPassword,
      sessionQuery.refetch,
    ]
  );
}
