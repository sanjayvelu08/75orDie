import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";

import { sendPasswordResetEmail } from "@/lib/email";
import prisma from "@/lib/prisma-client";
import { DEFAULT_THEME } from "@/lib/theme";

function resolveBaseURL(): string {
  const configured =
    process.env.BETTER_AUTH_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured;

  if (process.env.VERCEL_URL?.trim()) {
    return `https://${process.env.VERCEL_URL.trim()}`;
  }

  return "http://localhost:3000";
}

function resolveTrustedOrigins(): string[] {
  const origins = new Set<string>();
  const candidates = [
    process.env.BETTER_AUTH_URL?.trim(),
    process.env.NEXT_PUBLIC_APP_URL?.trim(),
    process.env.VERCEL_URL?.trim() ? `https://${process.env.VERCEL_URL.trim()}` : undefined,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      origins.add(new URL(candidate).origin);
    } catch {
      // Ignore malformed origin values
    }
  }

  if (process.env.NODE_ENV !== "production") {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
    origins.add("http://localhost:3001");
    origins.add("http://127.0.0.1:3001");
  }

  return Array.from(origins);
}

function createAuthInstance() {
  const secret = process.env.BETTER_AUTH_SECRET?.trim() || process.env.AUTH_SECRET?.trim();

  if (process.env.NODE_ENV === "production" && !secret) {
    throw new Error(
      "BETTER_AUTH_SECRET must be configured in the environment before running in production."
    );
  }

  return betterAuth({
    appName: "75orDie",
    baseURL: resolveBaseURL(),
    secret,
    trustedOrigins: resolveTrustedOrigins(),
    database: prismaAdapter(prisma, {
      provider: "postgresql",
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      requireEmailVerification: false,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendPasswordResetEmail({
          to: user.email,
          resetUrl: url,
        });
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // 24 hours
      cookieCache: {
        enabled: false,
      },
    },
    rateLimit: {
      enabled: true,
      storage: "memory",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": {
          window: 60,
          max: 10,
        },
        "/sign-up/email": {
          window: 60,
          max: 5,
        },
        "/request-password-reset": {
          window: 60,
          max: 5,
        },
        "/reset-password": {
          window: 60,
          max: 5,
        },
      },
    },
    advanced: {
      useSecureCookies:
        resolveBaseURL().startsWith("https://") ||
        (process.env.NODE_ENV === "production" &&
          !resolveBaseURL().startsWith("http://localhost") &&
          !resolveBaseURL().startsWith("http://127.0.0.1")),
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      },
      disableCSRFCheck: false,
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await prisma.student.upsert({
              where: { userId: user.id },
              update: {},
              create: {
                userId: user.id,
                name: "",
                department: "",
                preferences: {
                  create: {
                    theme: DEFAULT_THEME,
                  },
                },
              },
            });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

type BetterAuthInstance = ReturnType<typeof createAuthInstance>;

const globalForAuth = globalThis as unknown as {
  __betterAuth: BetterAuthInstance | undefined;
};

export function getAuth(): BetterAuthInstance {
  if (!globalForAuth.__betterAuth) {
    globalForAuth.__betterAuth = createAuthInstance();
  }
  return globalForAuth.__betterAuth;
}
