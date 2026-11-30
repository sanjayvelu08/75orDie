export type ConnectionStatus = "online" | "syncing" | "offline" | "reconnecting";

export interface SyncMetadata {
  syncVersion: number;
  profileVersion: number;
  timetableVersion: number;
  subjectVersions: Record<string, string>;
  periodVersions: Record<string, string>;
}

export type SyncConflictArea =
  | "profile"
  | "subject"
  | "timetable"
  | "attendance"
  | "notifications"
  | "preferences";

export interface SyncConflictInfo {
  area: SyncConflictArea;
  message: string;
  occurredAt: string;
}

export const EMPTY_SYNC_METADATA: SyncMetadata = {
  syncVersion: 0,
  profileVersion: 0,
  timetableVersion: 0,
  subjectVersions: {},
  periodVersions: {},
};
