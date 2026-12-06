import { describe, expect, it } from "vitest";
import type { SemesterSubject } from "@/domain/types";
import {
  computeSemesterOverview,
  filterSemesterSubjects,
} from "./semester-overview";

function makeSubject(
  id: string,
  attended: number,
  held: number,
  remainingClasses: number | null,
  isCompleted = false
): SemesterSubject {
  return {
    id,
    code: id.toUpperCase(),
    name: id,
    shortLabel: id.toUpperCase(),
    instructor: "Faculty",
    credits: 4,
    snapshot: {
      ordinaryAttended: attended,
      dl: 0,
      ml: 0,
      effectiveAttended: attended,
      held,
      threshold: 75,
    },
    remainingClasses,
    exceptionsApplied: 0,
    baseAttendanceDl: 0,
    lastTeachingDay: "2026-12-04",
    plannedLastTeachingDay: isCompleted ? null : "2026-12-18",
    isCompleted,
  };
}

describe("semester-level overview counters and filters", () => {
  const safeSub = makeSubject("java", 38, 42, 8, false); // safe (canStillMiss=8)
  const warnSub = makeSubject("fee", 31, 40, 4, false); // warn (canStillMiss=2)
  const dangerSub = makeSubject("cn", 35, 50, 10, false); // danger (below 75%)
  const completedHighOop = makeSubject("oop-high", 41, 50, 0, true); // 82%, completed (would be warn if active)
  const completedLowOop = makeSubject("oop-low", 25, 40, 0, true); // 62.5%, completed (would be danger if active)
  const unsetActive = makeSubject("dm", 32, 40, null, false); // active with unset deadline -> warn, NOT completed

  it("excludes completed subjects from SAFE / WARNING / DANGER counts and tracks them under completed", () => {
    const overview = computeSemesterOverview([
      safeSub,
      warnSub,
      dangerSub,
      completedHighOop,
      completedLowOop,
      unsetActive,
    ]);

    expect(overview).toEqual({
      safe: 1,
      warn: 2, // fee + dm (completedHighOop excluded!)
      danger: 1, // cn (completedLowOop excluded!)
      completed: 2,
      activeTotal: 4,
      total: 6,
    });
  });

  it("excludes completed subjects from active safety filters and supports a dedicated completed filter", () => {
    const list = [
      safeSub,
      warnSub,
      dangerSub,
      completedHighOop,
      completedLowOop,
    ];

    expect(filterSemesterSubjects(list, "all").map((s) => s.id)).toEqual([
      "java",
      "fee",
      "cn",
      "oop-high",
      "oop-low",
    ]);
    expect(filterSemesterSubjects(list, "safe").map((s) => s.id)).toEqual([
      "java",
    ]);
    expect(filterSemesterSubjects(list, "warn").map((s) => s.id)).toEqual([
      "fee",
    ]);
    expect(filterSemesterSubjects(list, "danger").map((s) => s.id)).toEqual([
      "cn",
    ]);
    expect(filterSemesterSubjects(list, "completed").map((s) => s.id)).toEqual([
      "oop-high",
      "oop-low",
    ]);
  });

  it("keeps active subjects with null planned deadline in active counts and never marks them completed", () => {
    const overview = computeSemesterOverview([unsetActive]);
    expect(overview.completed).toBe(0);
    expect(overview.activeTotal).toBe(1);
    expect(overview.warn).toBe(1);
    expect(filterSemesterSubjects([unsetActive], "completed")).toHaveLength(0);
  });
});
