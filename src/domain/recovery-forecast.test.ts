import { describe, it, expect } from "vitest";
import {
  computeRecoveryForecast,
  computeScheduleScenario,
  computeAttendanceReading,
  simulateAttendanceProjection,
} from "./attendance";
import { calculateRemainingClasses } from "@/lib/timetable/calendar";
import type { AttendanceSnapshot, Subject, TimetableSlot, DayOfWeek } from "./models";

const snap = (E: number, D: number, threshold = 75): AttendanceSnapshot => ({
  ordinaryAttended: E,
  dl: 0,
  ml: 0,
  effectiveAttended: E,
  held: D,
  threshold,
});

const subject = (code: string, name: string): Subject => ({
  id: `sub_${code}`,
  code,
  name,
  shortLabel: code,
  instructor: "",
  credits: 4,
});

const slots = (subjectId: string, days: DayOfWeek[]): TimetableSlot[] =>
  days.map((day, i) => ({
    id: `${subjectId}_${i}`,
    subjectId,
    day,
    startTime: "09:00",
    endTime: "10:00",
    room: "",
    building: "",
    type: "Lecture",
  }));

// Wed 2 Dec 2026 (local); counting starts the next day.
const REF = new Date(2026, 11, 2);

const cn = subject("CN", "Computer Networks");
const cnSlots = slots(cn.id, ["Monday", "Tuesday", "Tuesday", "Thursday"]);
const dbms = subject("DBMS", "Database Management Systems");
const dbmsSlots = slots(dbms.id, ["Monday", "Monday", "Thursday", "Thursday"]);

describe("timetable occurrence counting", () => {
  it("counts CN scheduled classes (Mon 1, Tue 2, Thu 1) through 18 Dec, including double lectures", () => {
    // Thu 3, Mon 7, Tue 8 (x2), Thu 10, Mon 14, Tue 15 (x2), Thu 17 => 1 + 1 + 2 + 1 + 1 + 2 + 1 = 9
    expect(calculateRemainingClasses(cn, cnSlots, "2026-12-18", REF)!.remaining).toBe(9);
  });

  it("counts DBMS (Mon 2, Thu 2) through 18 Dec", () => {
    // Thu 3, Mon 7, Thu 10, Mon 14, Thu 17 => 5 days x 2 = 10
    expect(calculateRemainingClasses(dbms, dbmsSlots, "2026-12-18", REF)!.remaining).toBe(10);
  });

  it("treats the last teaching day as inclusive and excludes later dates", () => {
    expect(calculateRemainingClasses(cn, cnSlots, "2026-12-17", REF)!.remaining).toBe(9); // Thu 17 included
    expect(calculateRemainingClasses(cn, cnSlots, "2026-12-16", REF)!.remaining).toBe(8); // Thu 17 excluded
    expect(calculateRemainingClasses(cn, cnSlots, "2026-12-02", REF)!.remaining).toBe(0); // nothing after today
  });

  it("does not count today's classes as remaining and respects a later reference date", () => {
    // Ref Thu 3 Dec: tomorrow is Fri 4 => Mon 7, Tue 8 (x2), Thu 10, Mon 14, Tue 15 (x2), Thu 17 = 8
    expect(calculateRemainingClasses(cn, cnSlots, "2026-12-18", new Date(2026, 11, 3))!.remaining).toBe(8);
  });

  it("returns null (forecast unavailable) when no timetable exists", () => {
    expect(calculateRemainingClasses(cn, [], "2026-12-18", REF)).toBeNull();
    const f = computeRecoveryForecast(snap(56, 78), null)!;
    expect(f.status).toBe("unavailable");
    expect(f.scheduledRemaining).toBeNull();
    expect(f.projectedPercentage).toBeNull();
  });
});

describe("recovery forecast formulas", () => {
  it("recalculates CN recovery from actual timetable through 18 Dec (56/78, R=9 -> 74.71%) and DBMS (56/78, R=10 -> 75%)", () => {
    // CN schedule-derived remaining classes from REF through 2026-12-18: R = 9 -> 65/87 = 74.71%, 1 additional needed
    const cnRemaining = calculateRemainingClasses(cn, cnSlots, "2026-12-18", REF)!.remaining;
    expect(cnRemaining).toBe(9);
    const fCn = computeRecoveryForecast(snap(56, 78), cnRemaining)!;
    expect(fCn.projectedPercentage).toBe(74.71); // 65/87
    expect(fCn.isAchievableWithinSchedule).toBe(false);
    expect(fCn.minScheduledToAttend).toBeNull();
    expect(fCn.additionalClassesBeyondSchedule).toBe(1);
    expect(fCn.status).toBe("additional");
    // Integer check: smallest x with 100(65+x) >= 75(87+x)
    expect(100 * (65 + 1) >= 75 * (87 + 1)).toBe(true);
    expect(100 * 65 >= 75 * 87).toBe(false);

    // DBMS: 56/78, R = 10 through 2026-12-18 -> 66/88 = 75%, achievable with all 10
    const dbmsRemaining = calculateRemainingClasses(dbms, dbmsSlots, "2026-12-18", REF)!.remaining;
    expect(dbmsRemaining).toBe(10);
    const fDbms = computeRecoveryForecast(snap(56, 78), dbmsRemaining)!;
    expect(fDbms.projectedPercentage).toBe(75); // 66/88
    expect(fDbms.isAchievableWithinSchedule).toBe(true);
    expect(fDbms.minScheduledToAttend).toBe(10);
    expect(fDbms.additionalClassesBeyondSchedule).toBe(0);
    expect(fDbms.status).toBe("scheduled");
  });

  it("minimum scheduled classes to attend when reachable through the schedule", () => {
    const f = computeRecoveryForecast(snap(60, 80), 5)!;
    expect(f.status).toBe("scheduled");
    expect(f.isAchievableWithinSchedule).toBe(true);
    expect(f.minScheduledToAttend).toBe(4);
    expect(f.additionalClassesBeyondSchedule).toBe(0);
    // 4 attended of 5 reaches 75%, 3 does not (missed classes still count as delivered)
    expect(computeScheduleScenario(snap(60, 80), 5, 4)!.meetsTarget).toBe(true);
    expect(computeScheduleScenario(snap(60, 80), 5, 3)!.meetsTarget).toBe(false);
  });

  it("target already met and safe even if every remaining class is skipped", () => {
    const f = computeRecoveryForecast(snap(70, 80), 4)!;
    expect(f.status).toBe("met");
    expect(f.minScheduledToAttend).toBe(0);
    expect(f.additionalClassesBeyondSchedule).toBe(0);
  });

  it("zero remaining classes", () => {
    const short = computeRecoveryForecast(snap(56, 78), 0)!;
    expect(short.scheduledRemaining).toBe(0);
    expect(short.status).toBe("additional");
    expect(short.additionalClassesBeyondSchedule).toBe(10);
    expect(computeRecoveryForecast(snap(70, 80), 0)!.status).toBe("met");
  });

  it("mathematically impossible when the target is 100% and not met", () => {
    const f = computeRecoveryForecast(snap(9, 10, 100), 3)!;
    expect(f.status).toBe("impossible");
    expect(f.additionalClassesBeyondSchedule).toBeNull();
  });

  it("completed subjects are never forecast forward", () => {
    const f = computeRecoveryForecast(snap(34, 40), 12, true)!;
    expect(f.status).toBe("completed");
    expect(f.scheduledRemaining).toBe(0);
    expect(f.projectedPercentage).toBe(85);
  });

  it("DL counts toward effective attendance and the denominator is unchanged", () => {
    const withDl: AttendanceSnapshot = { ordinaryAttended: 50, dl: 6, ml: 0, effectiveAttended: 56, held: 78, threshold: 75 };
    const f = computeRecoveryForecast(withDl, 5)!;
    expect(f.currentAttended).toBe(56);
    expect(f.currentHeld).toBe(78);
    expect(f.projectedPercentage).toBe(73.49);
  });
});

describe("hypothetical scenarios stay local and consistent", () => {
  it("attend 3 of the next 5 (missed classes still add to delivered)", () => {
    const s = computeScheduleScenario(snap(56, 78), 5, 3)!;
    expect(s.attended).toBe(59);
    expect(s.held).toBe(83);
    expect(s.percentage).toBe(71.08);
    expect(s.meetsTarget).toBe(false);
    expect(s.furtherNeeded).toBe(13); // ceil((75*83 - 100*59)/25)
  });

  it("bunk one / bunk two / attend all / custom counts are clamped to the schedule", () => {
    const all = computeScheduleScenario(snap(56, 78), 5, 5)!;
    expect(all.percentage).toBe(73.49);
    expect(computeScheduleScenario(snap(56, 78), 5, 4)!.attended).toBe(60); // bunk one
    expect(computeScheduleScenario(snap(56, 78), 5, 3)!.attended).toBe(59); // bunk two
    expect(computeScheduleScenario(snap(56, 78), 5, 99)!.attended).toBe(61); // clamped to R
    expect(computeScheduleScenario(snap(56, 78), 5, -4)!.attended).toBe(56); // clamped at 0
  });

  it("does not mutate the snapshot and leaves existing calculations unchanged", () => {
    const frozen = Object.freeze(snap(56, 78));
    computeScheduleScenario(frozen, 5, 2);
    computeRecoveryForecast(frozen, 5);
    expect(frozen.effectiveAttended).toBe(56);
    expect(frozen.held).toBe(78);
    expect(computeAttendanceReading(frozen, 5).percentage).toBe(71.79);
    expect(simulateAttendanceProjection(frozen, 0, 2)!.projectedHeld).toBe(80);
  });
});
