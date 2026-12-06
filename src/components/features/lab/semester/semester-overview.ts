import { computeAttendanceReading } from "@/domain/attendance";
import type { SemesterSubject } from "@/domain/types";

export type SemesterFilter = "all" | "safe" | "warn" | "danger" | "completed";

export interface SemesterOverviewCounts {
  safe: number;
  warn: number;
  danger: number;
  completed: number;
  activeTotal: number;
  total: number;
}

/**
 * Computes semester-level status counts.
 * Explicitly completed subjects (e.g. OOP) are counted separately under
 * `completed` and excluded from active SAFE / WARNING / DANGER counts.
 */
export function computeSemesterOverview(
  subjects: SemesterSubject[]
): SemesterOverviewCounts {
  let safe = 0;
  let warn = 0;
  let danger = 0;
  let completed = 0;

  for (const subject of subjects) {
    if (subject.isCompleted) {
      completed++;
      continue;
    }

    const reading = computeAttendanceReading(
      subject.snapshot,
      subject.remainingClasses || 0
    );
    if (reading.status === "safe") safe++;
    else if (reading.status === "warn") warn++;
    else danger++;
  }

  return {
    safe,
    warn,
    danger,
    completed,
    activeTotal: subjects.length - completed,
    total: subjects.length,
  };
}

/**
 * Filters subjects by semester status.
 * Active status filters (`safe`, `warn`, `danger`) exclude completed subjects;
 * `completed` returns only completed subjects; `all` returns every subject.
 */
export function filterSemesterSubjects(
  subjects: SemesterSubject[],
  filter: SemesterFilter
): SemesterSubject[] {
  if (filter === "all") return [...subjects];
  if (filter === "completed") {
    return subjects.filter((s) => Boolean(s.isCompleted));
  }

  return subjects.filter((s) => {
    if (s.isCompleted) return false;
    return (
      computeAttendanceReading(s.snapshot, s.remainingClasses || 0).status ===
      filter
    );
  });
}
