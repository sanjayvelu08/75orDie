import type { ThemePreference } from "@/types";

/** Class applied to <html> for the Spider-Man appearance. */
export const SPIDERMAN_CLASS = "spiderman";

export const THEME_PREFERENCES: ThemePreference[] = ["dark", "spiderman", "system"];

/**
 * Accepts any stored value and returns a supported theme.
 * Builds before the Spider-Man theme shipped a "light" option; those records
 * follow the system appearance now so nobody is silently forced to Dark.
 */
export function normalizeThemePreference(
  value: unknown,
  fallback: ThemePreference = "system"
): ThemePreference {
  if (value === "dark" || value === "spiderman" || value === "system") return value;
  if (value === "light") return "system";
  return fallback;
}
