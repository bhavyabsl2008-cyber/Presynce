import { describe, expect, it } from "vitest";
import { resolveBatch } from "./core";
import { calculateRemainingClasses, getScheduledSlotsForDate } from "./calendar";
import { completedFinalWeekCN, finalWeekDates } from "./final-week";

describe("G6 final week", () => {
  const { subjects, slots } = resolveBatch("G6");
  it("uses six one-hour periods Monday to Thursday and reserves Friday for the exam", () => {
    for (const date of finalWeekDates.slice(0, 4)) {
      const day = getScheduledSlotsForDate(date, slots, subjects, "G6");
      expect(day.map(s => subjects.find(sub => sub.id === s.subjectId)?.code)).toEqual(
        ["DBMS", "DBMS", "FEEII", "FEEII", "25CSE0202", "25CSE0202"]);
      expect(day.map(s => s.startTime)).toEqual(["09:00", "10:00", "11:00", "12:00", "14:00", "15:00"]);
    }
    expect(getScheduledSlotsForDate("2026-12-18", slots, subjects, "G6")).toEqual([]);
  });
  it("counts six future periods per active course from Monday and recognizes completed CN", () => {
    for (const code of ["DBMS", "FEEII", "25CSE0202", "CN"]) {
      const subject = subjects.find(s => s.code === code)!;
      expect(completedFinalWeekCN(subject, "G6")).toBe(code === "CN");
      expect(calculateRemainingClasses(subject, [], "2026-12-18", new Date(2026, 11, 14), "G6")?.remaining)
        .toBe(code === "CN" ? 0 : 6);
    }
  });
});
