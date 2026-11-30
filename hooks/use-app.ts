"use client";

import { createContext, useContext } from "react";

import type {
  ConnectionStatus,
  SyncConflictInfo,
  SyncMetadata,
} from "@/lib/sync-types";
import type {
  AppData,
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  Student,
  Subject,
  ThemePreference,
  Timetable,
  UserPreferences,
} from "@/types";

export interface AppContextValue {
  ready: boolean;
  dataLoaded: boolean;
  dataLoading: boolean;
  dataError: string | null;
  /** Number of mutations queued or in flight; drives the pending-save indicator. */
  pendingMutations: number;
  connectionStatus: ConnectionStatus;
  syncConflict: SyncConflictInfo | null;
  clearSyncConflict: () => void;
  syncMetadata: SyncMetadata;
  data: AppData;
  student: Student | null;
  profileLoading: boolean;
  profileError: string | null;
  subjects: Subject[];
  timetable: Timetable;
  records: AttendanceRecord[];
  notifications: AppNotification[];
  preferences: UserPreferences;
  refreshAppData: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  /** Saves student profile details to Neon PostgreSQL with optional version guard. */
  updateStudent: (
    name: string,
    department: string,
    expectedProfileVersion?: number
  ) => Promise<{ ok: boolean; error?: string; conflict?: boolean }>;
  addSubject: (name: string) => Promise<{ subject: Subject | null; error?: string }>;
  renameSubject: (id: string, name: string) => Promise<boolean>;
  deleteSubject: (id: string) => Promise<void>;
  setTimetableCell: (cellKey: string, subjectId: string | null) => void;
  saveTimetable: (expectedTimetableVersion?: number) => Promise<boolean>;
  /** Restores the last saved grid after cancelling edit mode. */
  cancelTimetableEdit: () => Promise<boolean>;
  addPeriod: (dateKey: string, subjectId: string) => boolean;
  /** Period ids with a save in flight; drives the per-card saving indicator. */
  savingPeriodIds: ReadonlySet<string>;
  setPeriodStatus: (dateKey: string, periodId: string, status: AttendanceStatus) => void;
  deletePeriod: (dateKey: string, periodId: string) => void;
  changePeriodSubject: (dateKey: string, periodId: string, subjectId: string) => void;
  setTheme: (theme: ThemePreference) => void;
  markAllNotificationsRead: () => void;
  /** Replaces this account's data with a validated backup (server-side, transactional). */
  importData: (data: AppData) => Promise<{ ok: boolean; error?: string }>;
  /** Deletes this account's app data while keeping the login intact. */
  resetData: () => Promise<{ ok: boolean; error?: string }>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used inside <AppProvider>.");
  }
  return context;
}
