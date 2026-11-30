"use client";

import { Check } from "lucide-react";

import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import type { Subject } from "@/types";

interface ChangeSubjectDialogProps {
  open: boolean;
  subjects: Subject[];
  currentSubjectId: string | null;
  onClose: () => void;
  onSelect: (subjectId: string) => void;
}

export function ChangeSubjectDialog({
  open,
  subjects,
  currentSubjectId,
  onClose,
  onSelect,
}: ChangeSubjectDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title="Change subject">
      <div className="space-y-1.5">
        {subjects.map((subject) => {
          const selected = subject.id === currentSubjectId;
          return (
            <button
              key={subject.id}
              onClick={() => {
                onSelect(subject.id);
                onClose();
              }}
              className={cn(
                "flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left text-sm transition-colors",
                selected
                  ? "border-accent/45 bg-accent/10 text-foreground"
                  : "border-border bg-elevated text-foreground hover:border-accent/35"
              )}
            >
              <span className="truncate">{subject.name}</span>
              {selected ? <Check className="h-4 w-4 shrink-0 text-accent" /> : null}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
