"use client";

import { Check, Info, LogOut, Mail, Pencil, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { SpiderWeb } from "@/components/brand/spider-web";
import { DataBackup } from "@/components/profile/data-backup";
import { ThemeSection } from "@/components/profile/theme-section";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useApp } from "@/hooks/use-app";
import { useAuth } from "@/lib/auth-hooks";
import { APP_VERSION } from "@/lib/constants";
import { initials } from "@/lib/utils";

export function ProfileView() {
  const {
    student,
    profileLoading,
    profileError,
    preferences,
    syncMetadata,
    updateStudent,
    refreshProfile,
  } = useApp();
  const { user, logout, pending: authPending } = useAuth();
  const { toast } = useToast();

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(student?.name ?? "");
  const [department, setDepartment] = useState(student?.department ?? "");
  const [editBaseProfileVersion, setEditBaseProfileVersion] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) {
      setName(student?.name ?? "");
      setDepartment(student?.department ?? "");
    }
  }, [student?.name, student?.department, editing]);

  const hasName = Boolean(student?.name.trim());
  const hasDepartment = Boolean(student?.department.trim());
  const isComplete = hasName && hasDepartment;
  const showForm = editing || (!profileLoading && !profileError && !isComplete);

  useEffect(() => {
    if (!showForm) {
      setEditBaseProfileVersion(null);
      return;
    }
    setEditBaseProfileVersion((prev) =>
      prev ?? (syncMetadata.profileVersion > 0 ? syncMetadata.profileVersion : null)
    );
  }, [showForm, syncMetadata.profileVersion]);

  const startEditing = () => {
    setName(student?.name ?? "");
    setDepartment(student?.department ?? "");
    setEditBaseProfileVersion(
      syncMetadata.profileVersion > 0 ? syncMetadata.profileVersion : null
    );
    setError(null);
    setEditing(true);
  };

  const handleCancel = () => {
    setEditing(false);
    setName(student?.name ?? "");
    setDepartment(student?.department ?? "");
    setEditBaseProfileVersion(null);
    setError(null);
  };

  const handleSave = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!name.trim() || !department.trim()) {
      setError("Enter your name and department.");
      return;
    }

    setSaving(true);
    setError(null);
    const result = await updateStudent(
      name,
      department,
      editBaseProfileVersion ?? undefined
    );
    setSaving(false);

    if (!result.ok) {
      if (result.conflict) {
        setEditBaseProfileVersion(null);
      }
      setError(result.error ?? "Unable to save profile.");
      return;
    }

    setEditing(false);
    setEditBaseProfileVersion(null);
    setError(null);
    toast(isComplete ? "Profile updated" : "Profile saved");
  };

  const handleSignOut = async () => {
    const ok = await logout();
    if (ok) {
      toast("Signed out", "info");
    } else {
      toast("Could not sign out", "error");
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-3">
      <Card className="relative overflow-hidden p-4">
        {preferences.theme === "spiderman" ? (
          <SpiderWeb
            className="pointer-events-none absolute -right-14 -top-14 h-44 w-44 text-accent"
            style={{ opacity: 0.08 }}
          />
        ) : null}

        {profileLoading && !student ? (
          <div className="relative flex items-center gap-3 py-1">
            <div className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-elevated" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-32 animate-pulse rounded bg-elevated" />
              <div className="h-3 w-24 animate-pulse rounded bg-elevated" />
            </div>
          </div>
        ) : profileError && !student ? (
          <div className="relative flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-foreground">Profile unavailable</p>
              <p className="mt-0.5 text-xs text-danger">{profileError}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void refreshProfile()}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            <div className="relative flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/10 text-[13px] font-semibold text-accent">
                {initials(student?.name ?? "")}
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
                  {hasName ? student?.name : "Complete your profile"}
                </h1>
                <p className="truncate text-xs text-muted">
                  {hasDepartment
                    ? student?.department
                    : hasName
                      ? "Department not added yet"
                      : "Add your name and department"}
                </p>
              </div>

              {isComplete ? (
                editing ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleCancel}
                    aria-label="Cancel edit"
                    disabled={saving}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={startEditing}
                    aria-label="Edit student details"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                )
              ) : null}
            </div>

            {showForm ? (
              <form onSubmit={handleSave} className="relative mt-3 space-y-2" noValidate>
                <Input
                  value={name}
                  onChange={(event) => {
                    if (!editing) setEditing(true);
                    setName(event.target.value);
                    setError(null);
                  }}
                  placeholder="Your name"
                  aria-label="Your name"
                  autoComplete="name"
                  maxLength={80}
                  className="h-11"
                  disabled={saving}
                />
                <Input
                  value={department}
                  onChange={(event) => {
                    if (!editing) setEditing(true);
                    setDepartment(event.target.value);
                    setError(null);
                  }}
                  placeholder="Your department"
                  aria-label="Your department"
                  autoComplete="organization"
                  maxLength={80}
                  className="h-11"
                  disabled={saving}
                />

                {editing &&
                editBaseProfileVersion !== null &&
                syncMetadata.profileVersion > editBaseProfileVersion ? (
                  <p className="text-xs text-danger">
                    Updated on another device ({student?.name || "empty"} /{" "}
                    {student?.department || "empty"}). Saving will conflict unless you
                    review the latest details.
                  </p>
                ) : null}

                {error ? <p className="text-xs text-danger">{error}</p> : null}

                <div className="flex justify-end pt-1">
                  <Button type="submit" size="sm" className="gap-1.5" disabled={saving}>
                    <Check className="h-3.5 w-3.5" />
                    {saving ? "Saving..." : "Save details"}
                  </Button>
                </div>
              </form>
            ) : null}
          </>
        )}
      </Card>

      {user ? (
        <Card className="flex items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <Mail className="h-[18px] w-[18px]" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Account</p>
              <p className="mt-0.5 truncate text-[11.5px] text-muted">{user.email}</p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleSignOut}
            disabled={authPending}
            className="shrink-0 gap-1.5"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </Card>
      ) : null}

      <ThemeSection />

      <DataBackup />

      <Card className="p-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Info className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">About</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              75orDie keeps your weekly timetable, daily periods and attendance history in
              one place.
            </p>
          </div>
        </div>
      </Card>

      <p className="px-1 text-[11px] font-medium text-muted">Version {APP_VERSION}</p>
    </div>
  );
}
