import type { Subject } from "./models";
import { parseCalendarDate } from "@/services/sync/attendance-date";

export const DEFAULT_SEMESTER_LAST_TEACHING_DAY = "2026-12-18";

function normalizeTokens(subject: Pick<Subject, "code" | "name" | "shortLabel">): string[] {
  return [subject.code, subject.name, subject.shortLabel]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());
}

export function isOopSubject(subject: Pick<Subject, "code" | "name" | "shortLabel">): boolean {
  const tokens = normalizeTokens(subject);
  return tokens.some(
    (t) =>
      t === "oop" ||
      t === "25cse0204" ||
      t.includes("object oriented") ||
      t.includes("object-oriented")
  );
}

/**
 * Explicit subject completion check: uses `subject.isCompleted` when set,
 * falling back to known completed dataset subjects (OOP) only — never
 * inferring completion from `plannedLastTeachingDay === null`.
 */
export function resolveSubjectCompleted(
  subject: Pick<Subject, "code" | "name" | "shortLabel" | "isCompleted">
): boolean {
  if (typeof subject.isCompleted === "boolean") {
    return subject.isCompleted;
  }
  return isOopSubject(subject);
}

/**
 * Returns the default planned last teaching day for a subject:
 * - OOP: null (already completed; excluded from 18 Dec default)
 * - All active semester subjects (CN, DBMS, Java, FEE-II, etc.): 2026-12-18
 */
export function getDefaultPlannedLastTeachingDay(
  subject: Pick<Subject, "code" | "name" | "shortLabel">
): string | null {
  if (isOopSubject(subject)) return null;
  return DEFAULT_SEMESTER_LAST_TEACHING_DAY;
}

/**
 * Returns the user's manually configured planned date if explicitly set (including null),
 * or falls back to the subject's default only when undefined.
 */
export function resolvePlannedLastTeachingDay(
  subject: Pick<Subject, "code" | "name" | "shortLabel" | "plannedLastTeachingDay">
): string | null {
  if (subject.plannedLastTeachingDay !== undefined) {
    if (subject.plannedLastTeachingDay === null) return null;
    return parseCalendarDate(subject.plannedLastTeachingDay) ?? null;
  }
  return getDefaultPlannedLastTeachingDay(subject);
}

/**
 * Formats an ISO YYYY-MM-DD date in UTC as "18 Dec 2026".
 */
export function formatDateShortUtc(isoDate: string | null | undefined, fallback = "Unavailable"): string {
  if (!isoDate) return fallback;
  const parsed = parseCalendarDate(isoDate);
  if (!parsed) return fallback;

  const [y, m, d] = parsed.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
