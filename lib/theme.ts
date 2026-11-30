import type { ThemePreference } from "@/types";

/** Class applied to <html> for the Emerald Noir appearance (the default theme). */
export const EMERALD_CLASS = "emerald";

/** Theme used when nothing has been stored yet. */
export const DEFAULT_THEME: ThemePreference = "emerald";

export const THEME_PREFERENCES: ThemePreference[] = ["emerald", "dark", "system"];

/**
 * Accepts any stored value and returns a supported theme.
 * The Spider-Man theme was replaced by Emerald Noir, so accounts that still
 * have it stored are moved to Emerald Noir. Builds before the Spider-Man theme
 * shipped a "light" option; those records follow the system appearance now.
 */
export function normalizeThemePreference(
  value: unknown,
  fallback: ThemePreference = DEFAULT_THEME
): ThemePreference {
  if (value === "emerald" || value === "dark" || value === "system") return value;
  if (value === "spiderman") return "emerald";
  if (value === "light") return "system";
  return fallback;
}
