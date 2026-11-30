"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useToast } from "@/components/ui/toast";
import { AppContext, type AppContextValue } from "@/hooks/use-app";
import { findRecord, updateRecordPeriods } from "@/lib/attendance";
import { useAuth } from "@/lib/auth-hooks";
import { APP_DATA_VERSION, DAY_START_HOUR, MAX_PERIODS_PER_DAY } from "@/lib/constants";
import { todayKey } from "@/lib/date";
import { createEmptyAppData } from "@/lib/storage";
import {
  fetchWithRetry,
  isNavigatorOnline,
  OfflineError,
  SYNC_MAX_BACKOFF_MS,
  SYNC_MIN_TRIGGER_GAP_MS,
  SYNC_POLL_INTERVAL_MS,
} from "@/lib/sync-client";
import {
  EMPTY_SYNC_METADATA,
  type ConnectionStatus,
  type SyncConflictArea,
  type SyncConflictInfo,
  type SyncMetadata,
} from "@/lib/sync-types";
import { DEFAULT_THEME, EMERALD_CLASS, normalizeThemePreference } from "@/lib/theme";
import { createId } from "@/lib/utils";
import { profileUpdateSchema } from "@/lib/validation/profile";
import type {
  AppData,
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  PeriodAttendance,
  Student,
  Subject,
  ThemePreference,
  Timetable,
} from "@/types";

const THEME_CACHE_KEY = "75ordie.theme";

function cacheThemeOnly(theme: ThemePreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_CACHE_KEY, theme);
  } catch {
    // ignore storage quota/private mode errors
  }
}

function readCachedTheme(): ThemePreference {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const cached = window.localStorage.getItem(THEME_CACHE_KEY);
    if (cached) return normalizeThemePreference(cached, DEFAULT_THEME);
  } catch {
    // ignore
  }
  return DEFAULT_THEME;
}

function normalizeServerData(payloadData: AppData): { data: AppData; theme: ThemePreference } {
  const normalizedTheme = normalizeThemePreference(payloadData.preferences?.theme, DEFAULT_THEME);
  return {
    theme: normalizedTheme,
    data: {
      ...createEmptyAppData(),
      ...payloadData,
      version: APP_DATA_VERSION,
      timetable: {
        ...createEmptyAppData().timetable,
        ...payloadData.timetable,
      },
      preferences: {
        theme: normalizedTheme,
      },
    },
  };
}

function formatFailureMessage(
  error: unknown,
  offlineMessage: string,
  networkMessage: string
): string {
  if (error instanceof OfflineError || !isNavigatorOnline()) {
    return offlineMessage;
  }
  return networkMessage;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, user, refetchSession } = useAuth();
  const { toast } = useToast();

  const [data, setData] = useState<AppData>(() => createEmptyAppData());
  const [ready, setReady] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("online");
  const [syncMetadata, setSyncMetadata] = useState<SyncMetadata>(EMPTY_SYNC_METADATA);
  const [syncConflict, setSyncConflict] = useState<SyncConflictInfo | null>(null);
  const [pendingMutations, setPendingMutations] = useState(0);
  const [savingPeriodIds, setSavingPeriodIds] = useState<ReadonlySet<string>>(
    () => new Set<string>()
  );

  const latestDataRef = useRef<AppData>(data);
  latestDataRef.current = data;

  const activeUserIdRef = useRef<string | null>(null);
  const hydrationGenRef = useRef(0);
  const syncEpochRef = useRef(0);
  const inFlightMutationsRef = useRef(0);

  const abortHydrateRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const retryBackoffMsRef = useRef(SYNC_POLL_INTERVAL_MS);
  const lastSyncAtRef = useRef(0);
  const mutationQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  const syncMetaRef = useRef<SyncMetadata>(EMPTY_SYNC_METADATA);
  const timetableGenRef = useRef(0);
  const attendanceGenRef = useRef(0);
  const preferencesGenRef = useRef(0);
  const periodIdMapRef = useRef(new Map<string, string>());
  const savingPeriodIdsRef = useRef(new Set<string>());
  const reminderKeysSentRef = useRef(new Set<string>());

  useEffect(() => {
    setConnectionStatus(isNavigatorOnline() ? "online" : "offline");
    setData((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        theme: readCachedTheme(),
      },
    }));
    setReady(true);
  }, []);

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const updateSyncMeta = useCallback(
    (updater: (current: SyncMetadata) => SyncMetadata) => {
      const next = updater(syncMetaRef.current);
      syncMetaRef.current = next;
      setSyncMetadata(next);
    },
    []
  );

  const resetAuthenticatedState = useCallback(
    (nextStatus?: ConnectionStatus) => {
      hydrationGenRef.current += 1;
      syncEpochRef.current += 1;
      abortHydrateRef.current?.abort();
      pollAbortRef.current?.abort();
      clearPollTimer();
      periodIdMapRef.current.clear();
      savingPeriodIdsRef.current.clear();
      setSavingPeriodIds(new Set<string>());
      reminderKeysSentRef.current.clear();
      syncMetaRef.current = EMPTY_SYNC_METADATA;
      retryBackoffMsRef.current = SYNC_POLL_INTERVAL_MS;
      setSyncMetadata(EMPTY_SYNC_METADATA);
      setSyncConflict(null);
      setData({
        ...createEmptyAppData(),
        preferences: { theme: readCachedTheme() },
      });
      setDataLoaded(false);
      setDataLoading(false);
      setDataError(null);
      setConnectionStatus(nextStatus ?? (isNavigatorOnline() ? "online" : "offline"));
    },
    [clearPollTimer]
  );

  const handleUnauthorizedResponse = useCallback(() => {
    resetAuthenticatedState(isNavigatorOnline() ? "online" : "offline");
    void refetchSession();
  }, [refetchSession, resetAuthenticatedState]);

  const applyServerSnapshot = useCallback(
    (
      incomingData: AppData,
      incomingSync: SyncMetadata | undefined,
      options?: { force?: boolean }
    ) => {
      const currentVersion = syncMetaRef.current.syncVersion;
      const incomingVersion = incomingSync?.syncVersion ?? 0;

      if (
        !options?.force &&
        incomingVersion > 0 &&
        currentVersion > 0 &&
        incomingVersion < currentVersion
      ) {
        return;
      }

      const normalized = normalizeServerData(incomingData);
      cacheThemeOnly(normalized.theme);
      setData(normalized.data);

      if (incomingSync) {
        syncMetaRef.current = incomingSync;
        setSyncMetadata(incomingSync);
      }
    },
    []
  );

  const reportConflict = useCallback(
    (area: SyncConflictArea, message: string) => {
      setSyncConflict({
        area,
        message,
        occurredAt: new Date().toISOString(),
      });
      toast(message, "error");
    },
    [toast]
  );

  const clearSyncConflict = useCallback(() => {
    setSyncConflict(null);
  }, []);

  const markConnectionFailure = useCallback((error: unknown) => {
    if (error instanceof OfflineError || !isNavigatorOnline()) {
      setConnectionStatus("offline");
      return;
    }
    setConnectionStatus("reconnecting");
  }, []);

  const enqueueMutation = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    inFlightMutationsRef.current += 1;
    setPendingMutations(inFlightMutationsRef.current);
    syncEpochRef.current += 1;
    pollAbortRef.current?.abort();

    const run = async (): Promise<T> => {
      try {
        return await task();
      } finally {
        inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
        setPendingMutations(inFlightMutationsRef.current);
      }
    };

    const next = mutationQueueRef.current.then(run, run);
    mutationQueueRef.current = next.catch(() => undefined);
    return next;
  }, []);

  // Warn before an unload that would abort queued writes. In-app client
  // navigation keeps this provider mounted, so the queue keeps draining; a
  // reload or tab close is what can silently drop pending changes.
  useEffect(() => {
    if (pendingMutations === 0) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [pendingMutations]);

  const refreshAppData = useCallback(
    async (options?: { force?: boolean; silent?: boolean }) => {
      if (authStatus !== "authenticated" || !user?.id) {
        resetAuthenticatedState();
        return;
      }

      const gen = ++hydrationGenRef.current;
      const expectedUserId = user.id;
      abortHydrateRef.current?.abort();
      const controller = new AbortController();
      abortHydrateRef.current = controller;

      if (!options?.silent) {
        setDataLoading(true);
        setDataError(null);
      }

      try {
        const response = await fetchWithRetry("/api/app-data", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
          maxRetries: 2,
        });

        if (
          hydrationGenRef.current !== gen ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return;
        }

        if (response.status === 401) {
          handleUnauthorizedResponse();
          return;
        }

        const payload = (await response.json()) as {
          data?: AppData;
          sync?: SyncMetadata;
          error?: string;
        };
        if (
          hydrationGenRef.current !== gen ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return;
        }

        if (!response.ok || !payload.data) {
          setDataError(payload.error ?? "Unable to load your data.");
          setConnectionStatus("reconnecting");
          return;
        }

        applyServerSnapshot(payload.data, payload.sync, { force: options?.force ?? true });
        retryBackoffMsRef.current = SYNC_POLL_INTERVAL_MS;
        lastSyncAtRef.current = Date.now();
        setDataLoaded(true);
        setDataError(null);
        setConnectionStatus(isNavigatorOnline() ? "online" : "offline");
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          hydrationGenRef.current !== gen ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return;
        }
        markConnectionFailure(err);
        setDataError(
          formatFailureMessage(
            err,
            "You are offline. Reconnect to load your data.",
            "Network error while loading your data."
          )
        );
      } finally {
        if (hydrationGenRef.current === gen) {
          setDataLoading(false);
        }
      }
    },
    [
      applyServerSnapshot,
      authStatus,
      handleUnauthorizedResponse,
      markConnectionFailure,
      resetAuthenticatedState,
      user?.id,
    ]
  );

  // Account switch, sign-in, and logout lifecycle management
  useEffect(() => {
    if (authStatus === "loading") return;

    if (authStatus !== "authenticated" || !user?.id) {
      activeUserIdRef.current = null;
      resetAuthenticatedState();
      return;
    }

    if (activeUserIdRef.current !== user.id) {
      activeUserIdRef.current = user.id;
      resetAuthenticatedState();
    }

    void refreshAppData({ force: true });

    return () => {
      abortHydrateRef.current?.abort();
      pollAbortRef.current?.abort();
      clearPollTimer();
    };
  }, [authStatus, user?.id, clearPollTimer, refreshAppData, resetAuthenticatedState]);

  const runBackgroundSync = useCallback(
    async (trigger: "poll" | "visibility" | "focus" | "online" | "pageshow"): Promise<boolean> => {
      if (authStatus !== "authenticated" || !user?.id || !dataLoaded) {
        return false;
      }
      if (!isNavigatorOnline()) {
        setConnectionStatus("offline");
        return false;
      }
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return false;
      }
      if (inFlightMutationsRef.current > 0) {
        return true;
      }

      const now = Date.now();
      if (
        (trigger === "focus" || trigger === "visibility" || trigger === "pageshow") &&
        now - lastSyncAtRef.current < SYNC_MIN_TRIGGER_GAP_MS
      ) {
        return true;
      }
      lastSyncAtRef.current = now;

      const gen = hydrationGenRef.current;
      const startEpoch = syncEpochRef.current;
      const expectedUserId = user.id;
      const sinceVersion = syncMetaRef.current.syncVersion;

      pollAbortRef.current?.abort();
      const controller = new AbortController();
      pollAbortRef.current = controller;

      try {
        const response = await fetchWithRetry(
          `/api/app-data/sync?sinceVersion=${encodeURIComponent(String(sinceVersion))}`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
            maxRetries: trigger === "online" ? 2 : 0,
          }
        );

        if (
          hydrationGenRef.current !== gen ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return false;
        }

        if (response.status === 401) {
          handleUnauthorizedResponse();
          return false;
        }

        if (!response.ok) {
          setConnectionStatus("reconnecting");
          return false;
        }

        const payload = (await response.json()) as {
          changed?: boolean;
          syncVersion?: number;
          data?: AppData;
          sync?: SyncMetadata;
        };

        // Never apply a stale poll response if local mutations started or completed since poll began
        if (
          hydrationGenRef.current !== gen ||
          activeUserIdRef.current !== expectedUserId ||
          syncEpochRef.current !== startEpoch ||
          inFlightMutationsRef.current > 0
        ) {
          return true;
        }

        if (payload.changed && payload.data) {
          applyServerSnapshot(payload.data, payload.sync);
        }

        retryBackoffMsRef.current = SYNC_POLL_INTERVAL_MS;
        setConnectionStatus(isNavigatorOnline() ? "online" : "offline");
        return true;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return true;
        }
        if (
          hydrationGenRef.current !== gen ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return false;
        }
        markConnectionFailure(err);
        return false;
      }
    },
    [
      applyServerSnapshot,
      authStatus,
      dataLoaded,
      handleUnauthorizedResponse,
      markConnectionFailure,
      user?.id,
    ]
  );

  // Adaptive foreground polling + visibility + online/offline sync triggers
  useEffect(() => {
    if (authStatus !== "authenticated" || !user?.id || !dataLoaded) {
      clearPollTimer();
      pollAbortRef.current?.abort();
      return;
    }

    let cancelled = false;

    const scheduleNextPoll = (delayMs: number) => {
      clearPollTimer();
      if (cancelled) return;
      if (!isNavigatorOnline()) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;

      pollTimerRef.current = window.setTimeout(() => {
        void executePollCycle("poll");
      }, delayMs);
    };

    const executePollCycle = async (
      trigger: "poll" | "visibility" | "focus" | "online" | "pageshow"
    ) => {
      if (cancelled) return;
      const ok = await runBackgroundSync(trigger);
      if (cancelled) return;

      if (!isNavigatorOnline()) {
        clearPollTimer();
        return;
      }
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        clearPollTimer();
        return;
      }

      if (ok) {
        retryBackoffMsRef.current = SYNC_POLL_INTERVAL_MS;
      } else {
        retryBackoffMsRef.current = Math.min(
          SYNC_MAX_BACKOFF_MS,
          retryBackoffMsRef.current === SYNC_POLL_INTERVAL_MS
            ? 3_000
            : retryBackoffMsRef.current * 2
        );
      }
      scheduleNextPoll(retryBackoffMsRef.current);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        retryBackoffMsRef.current = SYNC_POLL_INTERVAL_MS;
        void executePollCycle("visibility");
      } else {
        clearPollTimer();
        pollAbortRef.current?.abort();
      }
    };

    const onFocus = () => {
      if (document.visibilityState === "visible" && isNavigatorOnline()) {
        void executePollCycle("focus");
      }
    };

    const onOnline = () => {
      retryBackoffMsRef.current = SYNC_POLL_INTERVAL_MS;
      setConnectionStatus("reconnecting");
      void executePollCycle("online");
    };

    const onOffline = () => {
      clearPollTimer();
      pollAbortRef.current?.abort();
      setConnectionStatus("offline");
    };

    const onPageShow = () => {
      if (document.visibilityState === "visible" && isNavigatorOnline()) {
        void executePollCycle("pageshow");
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (isNavigatorOnline() && document.visibilityState === "visible") {
      scheduleNextPoll(SYNC_POLL_INTERVAL_MS);
    }

    return () => {
      cancelled = true;
      clearPollTimer();
      pollAbortRef.current?.abort();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authStatus, user?.id, dataLoaded, clearPollTimer, runBackgroundSync]);

  // Apply resolved theme class to <html> without touching 75ordie.app-data.v1
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const preference = normalizeThemePreference(data.preferences.theme);
      const emerald = preference === EMERALD_CLASS;
      const isSystem = preference === "system";
      const usesDarkPalette = emerald || (isSystem ? media.matches : preference === "dark");

      const root = document.documentElement;
      root.classList.toggle(EMERALD_CLASS, emerald);
      root.classList.toggle("dark", usesDarkPalette);
      root.classList.toggle("system", isSystem);
      root.style.colorScheme = usesDarkPalette ? "dark" : "light";
    };

    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [data.preferences.theme, ready]);

  // 5 PM attendance reminder synced safely with dedupe key in Neon
  useEffect(() => {
    if (!ready || !dataLoaded || authStatus !== "authenticated") return;

    const check = () => {
      if (!isNavigatorOnline()) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;

      const now = new Date();
      if (now.getHours() < DAY_START_HOUR) return;

      const dateKey = todayKey();
      const record = findRecord(latestDataRef.current.attendance, dateKey);
      const marked = record ? record.periods.filter((p) => p.status !== null).length : 0;
      if (marked >= MAX_PERIODS_PER_DAY) return;

      const dedupeKey = `day-reminder:${dateKey}`;
      if (
        reminderKeysSentRef.current.has(dedupeKey) ||
        latestDataRef.current.notifications.some((n) => n.dateKey === dedupeKey)
      ) {
        return;
      }

      reminderKeysSentRef.current.add(dedupeKey);
      const remaining = MAX_PERIODS_PER_DAY - marked;
      const message = `${remaining} of 8 periods ${remaining === 1 ? "is" : "are"} unmarked for today.`;

      void enqueueMutation(async () => {
        try {
          const response = await fetchWithRetry("/api/notifications", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              kind: "reminder",
              title: "Attendance reminder",
              message,
              dateKey: dedupeKey,
            }),
            maxRetries: 1,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return;
          }
          if (!response.ok) {
            reminderKeysSentRef.current.delete(dedupeKey);
            return;
          }
          const payload = (await response.json()) as {
            notification?: AppNotification;
            syncVersion?: number;
          };
          const notification = payload.notification;
          if (payload.syncVersion) {
            updateSyncMeta((curr) => ({
              ...curr,
              syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
            }));
          }
          if (!notification) return;

          setData((prev) => {
            if (prev.notifications.some((n) => n.id === notification.id || n.dateKey === dedupeKey)) {
              return prev;
            }
            return { ...prev, notifications: [notification, ...prev.notifications] };
          });
        } catch {
          reminderKeysSentRef.current.delete(dedupeKey);
        }
      });
    };

    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, [ready, dataLoaded, authStatus, enqueueMutation, handleUnauthorizedResponse, updateSyncMeta]);

  const refreshProfile = useCallback(async () => {
    if (authStatus !== "authenticated" || !user?.id) return;
    try {
      const response = await fetchWithRetry("/api/profile", {
        method: "GET",
        cache: "no-store",
        maxRetries: 1,
      });
      if (response.status === 401) {
        handleUnauthorizedResponse();
        return;
      }
      if (!response.ok) return;
      const payload = (await response.json()) as {
        student?: Student;
        sync?: { syncVersion?: number; profileVersion?: number };
      };
      if (payload.student) {
        setData((prev) => ({ ...prev, student: payload.student ?? prev.student }));
        setConnectionStatus(isNavigatorOnline() ? "online" : "offline");
      }
      if (payload.sync) {
        updateSyncMeta((curr) => ({
          ...curr,
          syncVersion: Math.max(curr.syncVersion, payload.sync?.syncVersion ?? curr.syncVersion),
          profileVersion: Math.max(
            curr.profileVersion,
            payload.sync?.profileVersion ?? curr.profileVersion
          ),
        }));
      }
    } catch (err) {
      markConnectionFailure(err);
    }
  }, [authStatus, handleUnauthorizedResponse, markConnectionFailure, updateSyncMeta, user?.id]);

  const updateStudent = useCallback(
    async (
      name: string,
      department: string,
      expectedProfileVersion?: number
    ): Promise<{ ok: boolean; error?: string; conflict?: boolean }> => {
      const parsed = profileUpdateSchema.safeParse({ name, department });
      if (!parsed.success) {
        return {
          ok: false,
          error: parsed.error.issues[0]?.message ?? "Enter your name and department.",
        };
      }

      return enqueueMutation(async () => {
        try {
          const baseVersion = expectedProfileVersion ?? syncMetaRef.current.profileVersion;
          const response = await fetchWithRetry("/api/profile", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: parsed.data.name,
              department: parsed.data.department,
              ...(baseVersion > 0 ? { expectedProfileVersion: baseVersion } : {}),
            }),
            maxRetries: 2,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return { ok: false, error: "Session expired. Sign in again." };
          }

          const payload = (await response.json()) as {
            student?: Student;
            error?: string;
            code?: string;
            sync?: { syncVersion?: number; profileVersion?: number };
          };

          if (response.status === 409) {
            if (payload.student) {
              setData((prev) => ({ ...prev, student: payload.student ?? prev.student }));
            }
            if (payload.sync) {
              updateSyncMeta((curr) => ({
                ...curr,
                syncVersion: Math.max(
                  curr.syncVersion,
                  payload.sync?.syncVersion ?? curr.syncVersion
                ),
                profileVersion: Math.max(
                  curr.profileVersion,
                  payload.sync?.profileVersion ?? curr.profileVersion
                ),
              }));
            }
            const msg =
              payload.error ?? "Profile changed on another device. Loaded latest details.";
            reportConflict("profile", msg);
            return { ok: false, conflict: true, error: msg };
          }

          if (!response.ok || !payload.student) {
            return {
              ok: false,
              error: payload.error ?? "Unable to save profile.",
            };
          }

          setData((prev) => ({ ...prev, student: payload.student ?? prev.student }));
          if (payload.sync) {
            updateSyncMeta((curr) => ({
              ...curr,
              syncVersion: Math.max(
                curr.syncVersion,
                payload.sync?.syncVersion ?? curr.syncVersion
              ),
              profileVersion: Math.max(
                curr.profileVersion,
                payload.sync?.profileVersion ?? curr.profileVersion
              ),
            }));
          }
          setConnectionStatus("online");
          return { ok: true };
        } catch (err) {
          markConnectionFailure(err);
          return {
            ok: false,
            error: formatFailureMessage(
              err,
              "You are offline. Profile changes were not saved.",
              "Network error while saving profile."
            ),
          };
        }
      });
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      reportConflict,
      updateSyncMeta,
    ]
  );

  const addSubject = useCallback(
    async (name: string): Promise<{ subject: Subject | null; error?: string }> => {
      const trimmed = name.trim();
      if (!trimmed) return { subject: null, error: "Enter a subject name." };
      if (
        latestDataRef.current.subjects.some(
          (s) => s.name.toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        return { subject: null, error: "That subject already exists." };
      }

      return enqueueMutation(async () => {
        try {
          const response = await fetchWithRetry("/api/subjects", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: trimmed }),
            maxRetries: 2,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return { subject: null, error: "Session expired. Sign in again." };
          }

          const payload = (await response.json()) as {
            subject?: Subject;
            subjectUpdatedAt?: string;
            syncVersion?: number;
            error?: string;
          };

          if (!response.ok || !payload.subject) {
            if (response.status === 409) {
              void refreshAppData({ force: true, silent: true });
            }
            return {
              subject: null,
              error: payload.error ?? "Could not add that subject.",
            };
          }

          const created = payload.subject;
          setData((prev) => {
            if (prev.subjects.some((s) => s.id === created.id)) return prev;
            return { ...prev, subjects: [...prev.subjects, created] };
          });
          updateSyncMeta((curr) => ({
            ...curr,
            syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
            subjectVersions: payload.subjectUpdatedAt
              ? { ...curr.subjectVersions, [created.id]: payload.subjectUpdatedAt }
              : curr.subjectVersions,
          }));
          setConnectionStatus("online");
          return { subject: created };
        } catch (err) {
          markConnectionFailure(err);
          return {
            subject: null,
            error: formatFailureMessage(
              err,
              "You are offline. Subject was not saved.",
              "Network error while adding subject."
            ),
          };
        }
      });
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      refreshAppData,
      updateSyncMeta,
    ]
  );

  const renameSubject = useCallback(
    async (id: string, name: string): Promise<boolean> => {
      const trimmed = name.trim();
      if (!trimmed) return false;
      if (
        latestDataRef.current.subjects.some(
          (s) => s.id !== id && s.name.toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        return false;
      }

      const previousData = latestDataRef.current;
      const expectedUpdatedAt = syncMetaRef.current.subjectVersions[id];

      setData((prev) => ({
        ...prev,
        subjects: prev.subjects.map((s) => (s.id === id ? { ...s, name: trimmed } : s)),
        attendance: prev.attendance.map((r) => ({
          ...r,
          periods: r.periods.map((p) => (p.subjectId === id ? { ...p, subjectName: trimmed } : p)),
        })),
      }));

      return enqueueMutation(async () => {
        try {
          const response = await fetchWithRetry(`/api/subjects/${encodeURIComponent(id)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: trimmed,
              ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
            }),
            maxRetries: 2,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return false;
          }

          const payload = (await response.json().catch(() => ({}))) as {
            subject?: Subject;
            subjectUpdatedAt?: string;
            periodVersions?: Record<string, string>;
            syncVersion?: number;
            code?: string;
            error?: string;
          };

          if (response.status === 409 && payload.code === "SUBJECT_CONFLICT") {
            reportConflict(
              "subject",
              payload.error ?? "This subject changed on another device. Loaded the latest name."
            );
            await refreshAppData({ force: true, silent: true });
            return false;
          }

          if (response.status === 404) {
            await refreshAppData({ force: true, silent: true });
            toast("That subject was removed on another device.", "info");
            return false;
          }

          if (!response.ok) {
            setData(previousData);
            toast(payload.error ?? "Unable to rename subject.", "error");
            return false;
          }

          updateSyncMeta((curr) => ({
            ...curr,
            syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
            subjectVersions: payload.subjectUpdatedAt
              ? { ...curr.subjectVersions, [id]: payload.subjectUpdatedAt }
              : curr.subjectVersions,
            periodVersions: payload.periodVersions
              ? { ...curr.periodVersions, ...payload.periodVersions }
              : curr.periodVersions,
          }));
          setConnectionStatus("online");
          return true;
        } catch (err) {
          setData(previousData);
          markConnectionFailure(err);
          toast(
            formatFailureMessage(
              err,
              "You are offline. Rename was not saved.",
              "Network error while renaming subject."
            ),
            "error"
          );
          return false;
        }
      });
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      refreshAppData,
      reportConflict,
      toast,
      updateSyncMeta,
    ]
  );

  const deleteSubject = useCallback(
    async (id: string): Promise<void> => {
      const previousData = latestDataRef.current;
      const expectedUpdatedAt = syncMetaRef.current.subjectVersions[id];

      setData((prev) => {
        const strip = (assignments: Record<string, string> | null) =>
          assignments
            ? Object.fromEntries(Object.entries(assignments).filter(([, sid]) => sid !== id))
            : assignments;
        return {
          ...prev,
          subjects: prev.subjects.filter((s) => s.id !== id),
          timetable: {
            ...prev.timetable,
            assignments: strip(prev.timetable.assignments) ?? {},
            saved: strip(prev.timetable.saved),
          },
          // History is kept: the server keeps each period with its subjectName
          // snapshot and only clears the subject link (ON DELETE SET NULL).
          attendance: prev.attendance.map((record) => ({
            ...record,
            periods: record.periods.some((period) => period.subjectId === id)
              ? record.periods.map((period) =>
                  period.subjectId === id ? { ...period, subjectId: "" } : period
                )
              : record.periods,
          })),
        };
      });

      await enqueueMutation(async () => {
        try {
          const query = expectedUpdatedAt
            ? `?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`
            : "";
          const response = await fetchWithRetry(
            `/api/subjects/${encodeURIComponent(id)}${query}`,
            {
              method: "DELETE",
              maxRetries: 2,
            }
          );
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return;
          }

          const payload = (await response.json().catch(() => ({}))) as {
            syncVersion?: number;
            timetableVersion?: number;
            code?: string;
            error?: string;
          };

          if (response.status === 409 && payload.code === "SUBJECT_CONFLICT") {
            reportConflict(
              "subject",
              payload.error ?? "This subject changed on another device before deletion."
            );
            await refreshAppData({ force: true, silent: true });
            return;
          }

          if (response.status === 404) {
            await refreshAppData({ force: true, silent: true });
            toast("That subject was already removed on another device.", "info");
            return;
          }

          if (!response.ok) {
            setData(previousData);
            toast(payload.error ?? "Unable to delete subject.", "error");
            return;
          }

          updateSyncMeta((curr) => {
            const nextSubjects = { ...curr.subjectVersions };
            delete nextSubjects[id];
            return {
              ...curr,
              syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
              timetableVersion: Math.max(
                curr.timetableVersion,
                payload.timetableVersion ?? curr.timetableVersion
              ),
              subjectVersions: nextSubjects,
            };
          });
          setConnectionStatus("online");
        } catch (err) {
          setData(previousData);
          markConnectionFailure(err);
          toast(
            formatFailureMessage(
              err,
              "You are offline. Subject removal was not saved.",
              "Network error while deleting subject."
            ),
            "error"
          );
        }
      });
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      refreshAppData,
      reportConflict,
      toast,
      updateSyncMeta,
    ]
  );

  const setTimetableCell = useCallback(
    (cellKey: string, subjectId: string | null) => {
      const myGen = ++timetableGenRef.current;
      const previousData = latestDataRef.current;
      const expectedPreviousSubjectId = previousData.timetable.assignments[cellKey] ?? null;

      setData((prev) => {
        const assignments = { ...prev.timetable.assignments };
        if (subjectId) assignments[cellKey] = subjectId;
        else delete assignments[cellKey];
        return { ...prev, timetable: { ...prev.timetable, assignments } };
      });

      void enqueueMutation(async () => {
        try {
          const response = await fetchWithRetry("/api/timetable", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              cellKey,
              subjectId,
              expectedPreviousSubjectId,
            }),
            maxRetries: 2,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return;
          }

          const payload = (await response.json().catch(() => ({}))) as {
            timetable?: Timetable;
            timetableVersion?: number;
            syncVersion?: number;
            error?: string;
          };

          if (response.status === 409) {
            if (payload.timetable) {
              setData((prev) => ({ ...prev, timetable: payload.timetable! }));
            } else if (timetableGenRef.current === myGen) {
              await refreshAppData({ force: true, silent: true });
            }
            updateSyncMeta((curr) => ({
              ...curr,
              syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
              timetableVersion: Math.max(
                curr.timetableVersion,
                payload.timetableVersion ?? curr.timetableVersion
              ),
            }));
            reportConflict(
              "timetable",
              payload.error ?? "This timetable slot changed on another device."
            );
            return;
          }

          if (!response.ok || !payload.timetable) {
            if (timetableGenRef.current === myGen) {
              await refreshAppData({ force: true, silent: true });
            }
            toast(payload.error ?? "Could not update timetable cell.", "error");
            return;
          }

          updateSyncMeta((curr) => ({
            ...curr,
            syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
            timetableVersion: Math.max(
              curr.timetableVersion,
              payload.timetableVersion ?? curr.timetableVersion
            ),
          }));

          if (timetableGenRef.current === myGen) {
            setData((prev) => ({ ...prev, timetable: payload.timetable! }));
          }
          setConnectionStatus("online");
        } catch (err) {
          markConnectionFailure(err);
          if (err instanceof OfflineError || !isNavigatorOnline()) {
            if (timetableGenRef.current === myGen) {
              setData((prev) => ({ ...prev, timetable: previousData.timetable }));
            }
          } else if (timetableGenRef.current === myGen) {
            await refreshAppData({ force: true, silent: true });
          }
          toast(
            formatFailureMessage(
              err,
              "You are offline. Timetable edit was not saved.",
              "Network error while updating timetable."
            ),
            "error"
          );
        }
      });
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      refreshAppData,
      reportConflict,
      toast,
      updateSyncMeta,
    ]
  );

  const saveTimetable = useCallback(
    async (expectedTimetableVersion?: number): Promise<boolean> => {
      const myGen = ++timetableGenRef.current;
      const previousData = latestDataRef.current;
      const assignmentsSnapshot = { ...previousData.timetable.assignments };

      setData((prev) => ({
        ...prev,
        timetable: {
          ...prev.timetable,
          saved: assignmentsSnapshot,
          savedAt: new Date().toISOString(),
        },
      }));

      return enqueueMutation(async () => {
        try {
          const baseVersion =
            expectedTimetableVersion ?? syncMetaRef.current.timetableVersion;
          const response = await fetchWithRetry("/api/timetable", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "save",
              assignments: assignmentsSnapshot,
              ...(baseVersion > 0 ? { expectedTimetableVersion: baseVersion } : {}),
            }),
            maxRetries: 2,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return false;
          }

          const payload = (await response.json().catch(() => ({}))) as {
            timetable?: Timetable;
            timetableVersion?: number;
            syncVersion?: number;
            error?: string;
          };

          if (response.status === 409) {
            if (payload.timetable) {
              setData((prev) => ({ ...prev, timetable: payload.timetable! }));
            } else {
              await refreshAppData({ force: true, silent: true });
            }
            updateSyncMeta((curr) => ({
              ...curr,
              syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
              timetableVersion: Math.max(
                curr.timetableVersion,
                payload.timetableVersion ?? curr.timetableVersion
              ),
            }));
            reportConflict(
              "timetable",
              payload.error ?? "Your timetable changed on another device. Loaded the latest version."
            );
            return false;
          }

          if (!response.ok || !payload.timetable) {
            if (timetableGenRef.current === myGen) {
              await refreshAppData({ force: true, silent: true });
            }
            toast(payload.error ?? "Could not save timetable.", "error");
            return false;
          }

          updateSyncMeta((curr) => ({
            ...curr,
            syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
            timetableVersion: Math.max(
              curr.timetableVersion,
              payload.timetableVersion ?? curr.timetableVersion
            ),
          }));

          if (timetableGenRef.current === myGen) {
            setData((prev) => ({ ...prev, timetable: payload.timetable! }));
          }
          setConnectionStatus("online");
          return true;
        } catch (err) {
          markConnectionFailure(err);
          if (err instanceof OfflineError || !isNavigatorOnline()) {
            setData((prev) => ({ ...prev, timetable: previousData.timetable }));
          } else if (timetableGenRef.current === myGen) {
            await refreshAppData({ force: true, silent: true });
          }
          toast(
            formatFailureMessage(
              err,
              "You are offline. Timetable changes were not saved.",
              "Network error while saving timetable."
            ),
            "error"
          );
          return false;
        }
      });
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      refreshAppData,
      reportConflict,
      toast,
      updateSyncMeta,
    ]
  );

  const cancelTimetableEdit = useCallback(async (): Promise<boolean> => {
    const myGen = ++timetableGenRef.current;
    setData((prev) => ({
      ...prev,
      timetable: { ...prev.timetable, assignments: { ...(prev.timetable.saved ?? {}) } },
    }));

    return enqueueMutation(async () => {
      try {
        const response = await fetchWithRetry("/api/timetable", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "cancel" }),
          maxRetries: 2,
        });
        if (response.status === 401) {
          handleUnauthorizedResponse();
          return false;
        }
        if (!response.ok) {
          if (timetableGenRef.current === myGen) {
            await refreshAppData({ force: true, silent: true });
          }
          return false;
        }
        const payload = (await response.json()) as {
          timetable?: Timetable;
          timetableVersion?: number;
          syncVersion?: number;
        };
        updateSyncMeta((curr) => ({
          ...curr,
          syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
          timetableVersion: Math.max(
            curr.timetableVersion,
            payload.timetableVersion ?? curr.timetableVersion
          ),
        }));
        if (payload.timetable && timetableGenRef.current === myGen) {
          setData((prev) => ({ ...prev, timetable: payload.timetable! }));
        }
        setConnectionStatus("online");
        return true;
      } catch (err) {
        markConnectionFailure(err);
        return false;
      }
    });
  }, [
    enqueueMutation,
    handleUnauthorizedResponse,
    markConnectionFailure,
    refreshAppData,
    updateSyncMeta,
  ]);

  const mergeServerAttendanceRecord = useCallback(
    (dateKey: string, record: AttendanceRecord | null, periodVersions?: Record<string, string>) => {
      setData((prev) => {
        if (!record) {
          return {
            ...prev,
            attendance: prev.attendance.filter((r) => r.date !== dateKey),
          };
        }
        const exists = prev.attendance.some((r) => r.date === dateKey);
        const nextList = exists
          ? prev.attendance.map((r) => (r.date === dateKey ? record : r))
          : [...prev.attendance, record].sort((a, b) => a.date.localeCompare(b.date));
        return { ...prev, attendance: nextList };
      });

      if (periodVersions) {
        updateSyncMeta((curr) => ({
          ...curr,
          periodVersions: { ...curr.periodVersions, ...periodVersions },
        }));
      }
    },
    [updateSyncMeta]
  );

  const addPeriod = useCallback(
    (dateKey: string, subjectId: string): boolean => {
      const subject = latestDataRef.current.subjects.find((s) => s.id === subjectId);
      if (!subject) return false;
      const existing = findRecord(latestDataRef.current.attendance, dateKey);
      if (existing && existing.periods.length >= MAX_PERIODS_PER_DAY) return false;

      if (!isNavigatorOnline()) {
        setConnectionStatus("offline");
        toast("You are offline. Period was not added.", "error");
        return false;
      }

      const tempId = createId("temp_period");
      const myGen = ++attendanceGenRef.current;
      const previousData = latestDataRef.current;

      setData((prev) => ({
        ...prev,
        attendance: updateRecordPeriods(prev.attendance, dateKey, (periods: PeriodAttendance[]) => {
          if (periods.length >= MAX_PERIODS_PER_DAY) return periods;
          return [
            ...periods,
            {
              id: tempId,
              position: periods.length + 1,
              subjectId,
              subjectName: subject.name,
              status: null,
            },
          ];
        }),
      }));

      void enqueueMutation(async () => {
        try {
          const response = await fetchWithRetry("/api/attendance", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              dateKey,
              subjectId,
              clientRequestId: tempId,
            }),
            maxRetries: 2,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return;
          }

          const payload = (await response.json()) as {
            record?: AttendanceRecord;
            periodId?: string;
            periodVersions?: Record<string, string>;
            syncVersion?: number;
            error?: string;
          };

          if (!response.ok || !payload.record) {
            if (attendanceGenRef.current === myGen) {
              await refreshAppData({ force: true, silent: true });
            }
            toast(payload.error ?? "Unable to add period.", "error");
            return;
          }

          if (payload.periodId) {
            periodIdMapRef.current.set(tempId, payload.periodId);
          }

          updateSyncMeta((curr) => ({
            ...curr,
            syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
            periodVersions: payload.periodVersions
              ? { ...curr.periodVersions, ...payload.periodVersions }
              : curr.periodVersions,
          }));

          if (attendanceGenRef.current === myGen) {
            mergeServerAttendanceRecord(dateKey, payload.record);
          } else if (payload.periodId) {
            const realPeriodId = payload.periodId;
            setData((prev) => ({
              ...prev,
              attendance: prev.attendance.map((rec) =>
                rec.date === dateKey
                  ? {
                      ...rec,
                      periods: rec.periods.map((p) =>
                        p.id === tempId ? { ...p, id: realPeriodId } : p
                      ),
                    }
                  : rec
              ),
            }));
          }
          setConnectionStatus("online");
        } catch (err) {
          markConnectionFailure(err);
          if (err instanceof OfflineError || !isNavigatorOnline()) {
            setData((prev) => ({ ...prev, attendance: previousData.attendance }));
          } else if (attendanceGenRef.current === myGen) {
            await refreshAppData({ force: true, silent: true });
          }
          toast(
            formatFailureMessage(
              err,
              "You are offline. Period was not added.",
              "Network error while adding period."
            ),
            "error"
          );
        }
      });

      return true;
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      mergeServerAttendanceRecord,
      refreshAppData,
      toast,
      updateSyncMeta,
    ]
  );

  const mutatePeriod = useCallback(
    async (
      dateKey: string,
      periodId: string,
      myGen: number,
      previousAttendance: AttendanceRecord[],
      body: { status?: AttendanceStatus | null; subjectId?: string },
      fallbackError: string
    ) => {
      const resolvedId = periodIdMapRef.current.get(periodId) ?? periodId;
      const expectedUpdatedAt = syncMetaRef.current.periodVersions[resolvedId];

      try {
        const response = await fetchWithRetry(
          `/api/attendance/periods/${encodeURIComponent(resolvedId)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...body,
              ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
            }),
            maxRetries: 2,
          }
        );
        if (response.status === 401) {
          handleUnauthorizedResponse();
          return;
        }

        const payload = (await response.json()) as {
          record?: AttendanceRecord;
          periodVersions?: Record<string, string>;
          syncVersion?: number;
          error?: string;
        };

        if (response.status === 409) {
          if (payload.record) {
            mergeServerAttendanceRecord(dateKey, payload.record, payload.periodVersions);
          } else {
            await refreshAppData({ force: true, silent: true });
          }
          updateSyncMeta((curr) => ({
            ...curr,
            syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
          }));
          reportConflict(
            "attendance",
            payload.error ?? "This attendance period changed on another device."
          );
          return;
        }

        if (response.status === 404) {
          await refreshAppData({ force: true, silent: true });
          toast("That attendance period changed or was removed on another device.", "info");
          return;
        }

        if (!response.ok || !payload.record) {
          if (attendanceGenRef.current === myGen) {
            await refreshAppData({ force: true, silent: true });
          }
          toast(payload.error ?? fallbackError, "error");
          return;
        }

        updateSyncMeta((curr) => ({
          ...curr,
          syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
        }));

        if (attendanceGenRef.current === myGen) {
          mergeServerAttendanceRecord(dateKey, payload.record, payload.periodVersions);
        }
        setConnectionStatus("online");
      } catch (err) {
        markConnectionFailure(err);
        if (err instanceof OfflineError || !isNavigatorOnline()) {
          setData((prev) => ({ ...prev, attendance: previousAttendance }));
        } else if (attendanceGenRef.current === myGen) {
          await refreshAppData({ force: true, silent: true });
        }
        toast(
          formatFailureMessage(
            err,
            "You are offline. Attendance change was not saved.",
            "Network error while saving attendance."
          ),
          "error"
        );
      }
    },
    [
      handleUnauthorizedResponse,
      markConnectionFailure,
      mergeServerAttendanceRecord,
      refreshAppData,
      reportConflict,
      toast,
      updateSyncMeta,
    ]
  );

  const markPeriodSaving = useCallback((periodId: string) => {
    savingPeriodIdsRef.current.add(periodId);
    setSavingPeriodIds(new Set(savingPeriodIdsRef.current));
  }, []);

  const clearPeriodSaving = useCallback((periodId: string) => {
    savingPeriodIdsRef.current.delete(periodId);
    setSavingPeriodIds(new Set(savingPeriodIdsRef.current));
  }, []);

  const setPeriodStatus = useCallback(
    (dateKey: string, periodId: string, status: AttendanceStatus) => {
      if (!isNavigatorOnline()) {
        setConnectionStatus("offline");
        toast("You are offline. Attendance change was not saved.", "error");
        return;
      }

      // A save for this period is already in flight: ignore repeat taps so the
      // same row is never patched twice from rapid taps.
      const resolvedId = periodIdMapRef.current.get(periodId) ?? periodId;
      if (savingPeriodIdsRef.current.has(resolvedId)) return;

      const myGen = ++attendanceGenRef.current;
      const previousAttendance = latestDataRef.current.attendance;

      setData((prev) => ({
        ...prev,
        attendance: updateRecordPeriods(prev.attendance, dateKey, (periods) =>
          periods.map((p) => (p.id === periodId ? { ...p, status } : p))
        ),
      }));

      markPeriodSaving(resolvedId);
      void enqueueMutation(async () => {
        try {
          await mutatePeriod(
            dateKey,
            periodId,
            myGen,
            previousAttendance,
            { status },
            "Unable to save attendance status."
          );
        } finally {
          clearPeriodSaving(resolvedId);
        }
      });
    },
    [clearPeriodSaving, enqueueMutation, markPeriodSaving, mutatePeriod, toast]
  );

  const changePeriodSubject = useCallback(
    (dateKey: string, periodId: string, subjectId: string) => {
      const subject = latestDataRef.current.subjects.find((s) => s.id === subjectId);
      if (!subject) return;

      if (!isNavigatorOnline()) {
        setConnectionStatus("offline");
        toast("You are offline. Subject change was not saved.", "error");
        return;
      }

      const resolvedId = periodIdMapRef.current.get(periodId) ?? periodId;
      if (savingPeriodIdsRef.current.has(resolvedId)) return;

      const myGen = ++attendanceGenRef.current;
      const previousAttendance = latestDataRef.current.attendance;

      setData((prev) => ({
        ...prev,
        attendance: updateRecordPeriods(prev.attendance, dateKey, (periods) =>
          periods.map((p) =>
            p.id === periodId ? { ...p, subjectId: subject.id, subjectName: subject.name } : p
          )
        ),
      }));

      markPeriodSaving(resolvedId);
      void enqueueMutation(async () => {
        try {
          await mutatePeriod(
            dateKey,
            periodId,
            myGen,
            previousAttendance,
            { subjectId },
            "Unable to change period subject."
          );
        } finally {
          clearPeriodSaving(resolvedId);
        }
      });
    },
    [clearPeriodSaving, enqueueMutation, markPeriodSaving, mutatePeriod, toast]
  );

  const deletePeriod = useCallback(
    (dateKey: string, periodId: string) => {
      if (!isNavigatorOnline()) {
        setConnectionStatus("offline");
        toast("You are offline. Period was not removed.", "error");
        return;
      }

      const myGen = ++attendanceGenRef.current;
      const previousAttendance = latestDataRef.current.attendance;

      setData((prev) => ({
        ...prev,
        attendance: updateRecordPeriods(prev.attendance, dateKey, (periods) =>
          periods.filter((p) => p.id !== periodId).map((p, i) => ({ ...p, position: i + 1 }))
        ),
      }));

      void enqueueMutation(async () => {
        const resolvedId = periodIdMapRef.current.get(periodId) ?? periodId;
        const expectedUpdatedAt = syncMetaRef.current.periodVersions[resolvedId];
        const query = expectedUpdatedAt
          ? `?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`
          : "";

        try {
          const response = await fetchWithRetry(
            `/api/attendance/periods/${encodeURIComponent(resolvedId)}${query}`,
            {
              method: "DELETE",
              maxRetries: 2,
            }
          );
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return;
          }

          const payload = (await response.json()) as {
            record?: AttendanceRecord | null;
            periodVersions?: Record<string, string>;
            syncVersion?: number;
            error?: string;
          };

          if (response.status === 409) {
            if (payload.record !== undefined) {
              mergeServerAttendanceRecord(dateKey, payload.record, payload.periodVersions);
            } else {
              await refreshAppData({ force: true, silent: true });
            }
            updateSyncMeta((curr) => ({
              ...curr,
              syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
            }));
            reportConflict(
              "attendance",
              payload.error ?? "This period changed on another device before removal."
            );
            return;
          }

          if (response.status === 404) {
            await refreshAppData({ force: true, silent: true });
            toast("That period was already removed on another device.", "info");
            return;
          }

          if (!response.ok) {
            if (attendanceGenRef.current === myGen) {
              await refreshAppData({ force: true, silent: true });
            }
            toast(payload.error ?? "Unable to delete period.", "error");
            return;
          }

          updateSyncMeta((curr) => {
            const nextPeriods = { ...curr.periodVersions };
            delete nextPeriods[resolvedId];
            return {
              ...curr,
              syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
              periodVersions: payload.periodVersions
                ? { ...nextPeriods, ...payload.periodVersions }
                : nextPeriods,
            };
          });

          if (attendanceGenRef.current === myGen) {
            mergeServerAttendanceRecord(dateKey, payload.record ?? null);
          }
          setConnectionStatus("online");
        } catch (err) {
          markConnectionFailure(err);
          if (err instanceof OfflineError || !isNavigatorOnline()) {
            setData((prev) => ({ ...prev, attendance: previousAttendance }));
          } else if (attendanceGenRef.current === myGen) {
            await refreshAppData({ force: true, silent: true });
          }
          toast(
            formatFailureMessage(
              err,
              "You are offline. Period deletion was not saved.",
              "Network error while deleting period."
            ),
            "error"
          );
        }
      });
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      mergeServerAttendanceRecord,
      refreshAppData,
      reportConflict,
      toast,
      updateSyncMeta,
    ]
  );

  const setTheme = useCallback(
    (theme: ThemePreference) => {
      const normalized = normalizeThemePreference(theme);
      const previousTheme = latestDataRef.current.preferences.theme;
      const myGen = ++preferencesGenRef.current;

      if (authStatus === "authenticated" && !isNavigatorOnline()) {
        setConnectionStatus("offline");
        toast("You are offline. Theme preference was not saved.", "error");
        return;
      }

      cacheThemeOnly(normalized);
      setData((prev) => ({
        ...prev,
        preferences: { ...prev.preferences, theme: normalized },
      }));

      if (authStatus !== "authenticated") return;

      void enqueueMutation(async () => {
        try {
          const response = await fetchWithRetry("/api/preferences", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ theme: normalized }),
            maxRetries: 2,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return;
          }
          if (!response.ok) {
            if (preferencesGenRef.current === myGen) {
              cacheThemeOnly(previousTheme);
              setData((prev) => ({
                ...prev,
                preferences: { theme: previousTheme },
              }));
            }
            toast("Unable to save theme preference.", "error");
            return;
          }
          const payload = (await response.json()) as {
            preferences?: { theme: ThemePreference };
            syncVersion?: number;
          };
          updateSyncMeta((curr) => ({
            ...curr,
            syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
          }));
          if (payload.preferences && preferencesGenRef.current === myGen) {
            cacheThemeOnly(payload.preferences.theme);
            setData((prev) => ({
              ...prev,
              preferences: { theme: payload.preferences!.theme },
            }));
          }
          setConnectionStatus("online");
        } catch (err) {
          markConnectionFailure(err);
          if (preferencesGenRef.current === myGen) {
            cacheThemeOnly(previousTheme);
            setData((prev) => ({
              ...prev,
              preferences: { theme: previousTheme },
            }));
          }
          toast(
            formatFailureMessage(
              err,
              "You are offline. Theme preference was not saved.",
              "Network error while saving theme."
            ),
            "error"
          );
        }
      });
    },
    [
      authStatus,
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      toast,
      updateSyncMeta,
    ]
  );

  const markAllNotificationsRead = useCallback(() => {
    if (!isNavigatorOnline()) {
      setConnectionStatus("offline");
      toast("You are offline. Notifications were not updated.", "error");
      return;
    }

    const previousNotifications = latestDataRef.current.notifications;
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));

    void enqueueMutation(async () => {
      try {
        const response = await fetchWithRetry("/api/notifications", {
          method: "PATCH",
          maxRetries: 2,
        });
        if (response.status === 401) {
          handleUnauthorizedResponse();
          return;
        }
        if (!response.ok) {
          setData((prev) => ({ ...prev, notifications: previousNotifications }));
          toast("Unable to mark notifications read.", "error");
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as {
          syncVersion?: number;
        };
        if (payload.syncVersion) {
          updateSyncMeta((curr) => ({
            ...curr,
            syncVersion: Math.max(curr.syncVersion, payload.syncVersion ?? curr.syncVersion),
          }));
        }
        setConnectionStatus("online");
      } catch (err) {
        markConnectionFailure(err);
        setData((prev) => ({ ...prev, notifications: previousNotifications }));
        toast(
          formatFailureMessage(
            err,
            "You are offline. Notifications were not updated.",
            "Network error while updating notifications."
          ),
          "error"
        );
      }
    });
  }, [
    enqueueMutation,
    handleUnauthorizedResponse,
    markConnectionFailure,
    toast,
    updateSyncMeta,
  ]);

  /**
   * Replaces this account's data on the server with a validated backup and
   * reloads the authoritative snapshot. The server performs the replace in a
   * single transaction, so a failed request leaves the previous data intact.
   */
  const importData = useCallback(
    async (next: AppData): Promise<{ ok: boolean; error?: string }> => {
      if (!isNavigatorOnline()) {
        setConnectionStatus("offline");
        return { ok: false, error: "You are offline. The backup was not imported." };
      }

      return enqueueMutation(async () => {
        try {
          const response = await fetchWithRetry("/api/backup/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: next }),
            maxRetries: 0,
          });
          if (response.status === 401) {
            handleUnauthorizedResponse();
            return { ok: false, error: "Your session expired. Sign in and import again." };
          }
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          if (!response.ok) {
            return { ok: false, error: payload.error ?? "The backup could not be imported." };
          }
          await refreshAppData({ force: true, silent: true });
          setConnectionStatus("online");
          return { ok: true };
        } catch (err) {
          markConnectionFailure(err);
          return {
            ok: false,
            error: formatFailureMessage(
              err,
              "You are offline. The backup was not imported.",
              "Network error while importing the backup. Nothing was changed."
            ),
          };
        }
      });
    },
    [
      enqueueMutation,
      handleUnauthorizedResponse,
      markConnectionFailure,
      refreshAppData,
    ]
  );

  /** Deletes this account's app data on the server; the login stays valid. */
  const resetData = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!isNavigatorOnline()) {
      setConnectionStatus("offline");
      return { ok: false, error: "You are offline. Your data was not reset." };
    }

    return enqueueMutation(async () => {
      try {
        const response = await fetchWithRetry("/api/backup/reset", {
          method: "POST",
          maxRetries: 0,
        });
        if (response.status === 401) {
          handleUnauthorizedResponse();
          return { ok: false, error: "Your session expired. Sign in and try again." };
        }
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        if (!response.ok) {
          return { ok: false, error: payload.error ?? "Your data could not be reset." };
        }
        await refreshAppData({ force: true, silent: true });
        setConnectionStatus("online");
        return { ok: true };
      } catch (err) {
        markConnectionFailure(err);
        return {
          ok: false,
          error: formatFailureMessage(
            err,
            "You are offline. Your data was not reset.",
            "Network error while resetting your data. Nothing was changed."
          ),
        };
      }
    });
  }, [
    enqueueMutation,
    handleUnauthorizedResponse,
    markConnectionFailure,
    refreshAppData,
  ]);

  const refreshAllCallback = useCallback(async () => {
    await refreshAppData({ force: true });
  }, [refreshAppData]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      dataLoaded,
      dataLoading,
      dataError,
      pendingMutations,
      connectionStatus,
      syncConflict,
      clearSyncConflict,
      syncMetadata,
      data,
      student: data.student,
      profileLoading: dataLoading,
      profileError: dataError,
      subjects: data.subjects,
      timetable: data.timetable,
      records: data.attendance,
      notifications: data.notifications,
      preferences: data.preferences,
      refreshAppData: refreshAllCallback,
      refreshProfile,
      updateStudent,
      addSubject,
      renameSubject,
      deleteSubject,
      setTimetableCell,
      saveTimetable,
      cancelTimetableEdit,
      addPeriod,
      savingPeriodIds,
      setPeriodStatus,
      deletePeriod,
      changePeriodSubject,
      setTheme,
      markAllNotificationsRead,
      importData,
      resetData,
    }),
    [
      ready,
      dataLoaded,
      dataLoading,
      dataError,
      pendingMutations,
      connectionStatus,
      syncConflict,
      clearSyncConflict,
      syncMetadata,
      data,
      refreshAllCallback,
      refreshProfile,
      updateStudent,
      addSubject,
      renameSubject,
      deleteSubject,
      setTimetableCell,
      saveTimetable,
      cancelTimetableEdit,
      addPeriod,
      savingPeriodIds,
      setPeriodStatus,
      deletePeriod,
      changePeriodSubject,
      setTheme,
      markAllNotificationsRead,
      importData,
      resetData,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
