"use client";

import { Check, Pencil, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";

import { AttendanceSummary } from "@/components/dashboard/attendance-summary";
import { TimetableGrid } from "@/components/dashboard/timetable-grid";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useApp } from "@/hooks/use-app";
import { timetableKey } from "@/lib/constants";
import type { Subject } from "@/types";

export function DashboardView() {
  const {
    subjects,
    timetable,
    records,
    addSubject,
    renameSubject,
    deleteSubject,
    setTimetableCell,
    saveTimetable,
    cancelTimetableEdit,
  } = useApp();
  const { toast } = useToast();

  const [editing, setEditing] = useState(false);
  const [subjectName, setSubjectName] = useState("");
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [addingSubject, setAddingSubject] = useState(false);
  const [savingTimetable, setSavingTimetable] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renamingSaving, setRenamingSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Subject | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleAddSubject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmed = subjectName.trim();
    if (!trimmed) {
      setSubjectError("Enter a subject name.");
      return;
    }
    if (subjects.some((subject) => subject.name.toLowerCase() === trimmed.toLowerCase())) {
      setSubjectError("That subject already exists.");
      return;
    }

    setAddingSubject(true);
    const { subject: created, error } = await addSubject(trimmed);
    setAddingSubject(false);

    if (!created) {
      setSubjectError(error ?? "Could not add that subject.");
      return;
    }

    setSubjectName("");
    setSubjectError(null);
  };

  const startRename = (subject: Subject) => {
    setRenamingId(subject.id);
    setRenameValue(subject.name);
    setRenameError(null);
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameValue("");
    setRenameError(null);
  };

  const handleRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renamingId) return;

    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError("Enter a subject name.");
      return;
    }
    if (
      subjects.some(
        (subject) => subject.id !== renamingId && subject.name.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setRenameError("That subject already exists.");
      return;
    }

    setRenamingSaving(true);
    const ok = await renameSubject(renamingId, trimmed);
    setRenamingSaving(false);

    if (!ok) {
      setRenameError("Could not rename that subject.");
      return;
    }

    cancelRename();
    toast("Subject renamed");
  };

  const handleDeleteSubject = async () => {
    if (!deleteTarget) return;
    setDeletingId(deleteTarget.id);
    await deleteSubject(deleteTarget.id);
    setDeletingId(null);
    cancelRename();
  };

  const handleSave = async () => {
    setSavingTimetable(true);
    const ok = await saveTimetable();
    setSavingTimetable(false);
    if (!ok) return;

    setEditing(false);
    setSubjectName("");
    setSubjectError(null);
    cancelRename();
    toast("Timetable saved");
  };

  const handleCancel = () => {
    void cancelTimetableEdit();
    setEditing(false);
    setSubjectName("");
    setSubjectError(null);
    cancelRename();
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="timetable-heading">
        <div className="mb-2.5 flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2
            id="timetable-heading"
            className="text-[15px] font-semibold tracking-tight text-foreground"
          >
            Weekly Timetable
          </h2>

          {editing ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleCancel}
              disabled={savingTimetable}
              className="text-foreground"
            >
              <X className="h-4 w-4" />
              Cancel
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditing(true)}
              className="border-accent/50 text-accent hover:border-accent/70 hover:bg-accent/[0.06] hover:text-accent"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </Button>
          )}
        </div>

        {editing ? (
          <Card className="mb-2.5 p-3.5 sm:p-4">
            <h3 className="text-[13px] font-semibold tracking-tight text-foreground">
              Subjects
            </h3>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
              Add subjects before assigning them to your timetable.
            </p>

            <form onSubmit={handleAddSubject} className="mt-3 flex max-w-md gap-2">
              <Input
                value={subjectName}
                onChange={(event) => {
                  setSubjectName(event.target.value);
                  setSubjectError(null);
                }}
                placeholder="Subject name"
                aria-label="Subject name"
                maxLength={60}
                className="h-11 flex-1"
                disabled={addingSubject}
              />
              <Button
                type="submit"
                className="h-11 shrink-0 px-4"
                disabled={addingSubject}
              >
                {addingSubject ? "Adding..." : "Add"}
              </Button>
            </form>

            {subjectError ? (
              <p className="mt-2 text-xs text-danger">{subjectError}</p>
            ) : null}

            {subjects.length > 0 ? (
              <ul className="mt-3 space-y-1.5">
                {subjects.map((subject) => {
                  const renaming = renamingId === subject.id;

                  return (
                    <li key={subject.id}>
                      {renaming ? (
                        <form onSubmit={handleRename} className="flex items-center gap-1.5">
                          <Input
                            value={renameValue}
                            onChange={(event) => {
                              setRenameValue(event.target.value);
                              setRenameError(null);
                            }}
                            aria-label={`New name for ${subject.name}`}
                            maxLength={60}
                            className="h-10 flex-1"
                            autoFocus
                            disabled={renamingSaving}
                          />
                          <Button
                            type="submit"
                            size="sm"
                            className="h-10 px-3"
                            disabled={renamingSaving}
                            aria-label={`Save name for ${subject.name}`}
                          >
                            <Check className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-10 px-3 text-foreground"
                            onClick={cancelRename}
                            disabled={renamingSaving}
                            aria-label="Cancel rename"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </form>
                      ) : (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-elevated px-3 py-1.5">
                          <span className="truncate text-[13px] font-medium text-foreground">
                            {subject.name}
                          </span>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => startRename(subject)}
                              aria-label={`Rename ${subject.name}`}
                              disabled={deletingId === subject.id}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-card hover:text-foreground disabled:opacity-40"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(subject)}
                              aria-label={`Delete ${subject.name}`}
                              disabled={deletingId === subject.id}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      {renaming && renameError ? (
                        <p className="mt-1 text-xs text-danger">{renameError}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
                No subjects yet — add one above.
              </p>
            )}
          </Card>
        ) : null}

        <Card className="p-3 sm:p-4">
          <TimetableGrid
            subjects={subjects}
            assignments={timetable.assignments}
            editing={editing}
            onAssign={(day, period, subjectId) =>
              setTimetableCell(timetableKey(day, period), subjectId)
            }
          />
        </Card>

        {editing ? (
          <div className="mt-2.5 flex justify-end">
            <Button onClick={handleSave} disabled={savingTimetable}>
              {savingTimetable ? "Saving..." : "Save"}
            </Button>
          </div>
        ) : null}
      </section>

      <AttendanceSummary subjects={subjects} records={records} />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete subject"
        message={
          deleteTarget
            ? `Delete "${deleteTarget.name}"? Its timetable slots are cleared. Past attendance is kept — those marked periods stay in your history with the subject name recorded.`
            : ""
        }
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => {
          void handleDeleteSubject();
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
