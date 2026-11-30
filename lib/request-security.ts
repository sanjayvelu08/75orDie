import type { NextRequest } from "next/server";

/**
 * Defense-in-depth CSRF check for mutating API routes.
 * Rejects cross-site Fetch Metadata requests and untrusted Origin headers.
 */
export function verifySameOrigin(request: NextRequest): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return false;
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    // Non-browser clients without Origin/cookies or same-origin callers without Origin;
    // session cookies still use HttpOnly + SameSite=Lax.
    return true;
  }

  let originHost: string;
  try {
    originHost = new URL(origin).origin;
  } catch {
    return false;
  }

  const allowedOrigins = new Set<string>([request.nextUrl.origin]);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost) {
    allowedOrigins.add(`${forwardedProto}://${forwardedHost}`);
  }

  for (const envUrl of [process.env.BETTER_AUTH_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    if (!envUrl) continue;
    try {
      allowedOrigins.add(new URL(envUrl).origin);
    } catch {
      // ignore invalid env URL
    }
  }

  return allowedOrigins.has(originHost);
}
