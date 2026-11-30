import type { AppData } from "@/types";
import { APP_DATA_VERSION } from "@/lib/constants";
import { DEFAULT_THEME } from "@/lib/theme";

export const STORAGE_KEY = "75ordie.app-data.v1";
export const MIGRATION_SNAPSHOT_KEY = "75ordie.app-data.v1.pre-migration-snapshot";

export interface PreMigrationSnapshot {
  capturedAt: string;
  storageKey: string;
  raw: string;
  data: AppData;
}

export function createEmptyAppData(): AppData {
  return {
    version: APP_DATA_VERSION,
    student: null,
    subjects: [],
    timetable: { assignments: {}, saved: null, savedAt: null },
    attendance: [],
    notifications: [],
    preferences: { theme: DEFAULT_THEME },
  };
}

export function loadRawAppDataString(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function loadAppData(): AppData | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AppData;
  } catch {
    return null;
  }
}

export function persistAppData(data: AppData): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage can be unavailable (private mode, quota). The app keeps working
    // in memory for the session.
  }
}

export function clearAppData(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Captures a recoverable pre-migration copy of the original LocalStorage payload
 * under a separate key without modifying or deleting `STORAGE_KEY`.
 */
export function savePreMigrationSnapshot(raw: string, data: AppData): PreMigrationSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const existingRaw = window.localStorage.getItem(MIGRATION_SNAPSHOT_KEY);
    if (existingRaw) {
      const parsedExisting = JSON.parse(existingRaw) as Partial<PreMigrationSnapshot>;
      if (parsedExisting.raw === raw && parsedExisting.capturedAt && parsedExisting.data) {
        return parsedExisting as PreMigrationSnapshot;
      }
    }

    const snapshot: PreMigrationSnapshot = {
      capturedAt: new Date().toISOString(),
      storageKey: STORAGE_KEY,
      raw,
      data,
    };
    window.localStorage.setItem(MIGRATION_SNAPSHOT_KEY, JSON.stringify(snapshot));
    return snapshot;
  } catch {
    return null;
  }
}

export function loadPreMigrationSnapshot(): PreMigrationSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MIGRATION_SNAPSHOT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PreMigrationSnapshot;
  } catch {
    return null;
  }
}
