import { describe, expect, it } from "vitest";
import {
  computeAttendanceReading,
  computeRecoveryForecast,
  computeScheduleScenario,
  simulateAttendanceProjection,
} from "@/domain/attendance";
import type { AttendanceSnapshot } from "@/domain/models";
import {
  buildSubjectCardSummary,
  formatHypotheticalRecoveryMessage,
  formatScheduleScenarioMessage,
} from "./subject-card-copy";

function makeSnapshot(attended: number, held: number, threshold = 75): AttendanceSnapshot {
  return {
    ordinaryAttended: attended,
    dl: 0,
    ml: 0,
    effectiveAttended: attended,
    held,
    threshold,
  };
}

describe("buildSubjectCardSummary", () => {
  it("handles below-75% recoverable within scheduled classes", () => {
    const snap = makeSnapshot(37, 50); // 74.0%, R=20 -> minAttend=16, canMiss=4
    const forecast = computeRecoveryForecast(snap, 20, false);
    const reading = computeAttendanceReading(snap, 20);
    const summary = buildSubjectCardSummary(forecast, reading, "2026-12-18");

    expect(summary.statusLabel).toBe("Below target");
    expect(summary.statusTone).toBe("danger");
    expect(summary.recommendation).toBe(
      "Attend 16 of your next 20 classes to reach 75%."
    );
    expect(summary.classesRemainingDisplay).toBe("20");
    expect(summary.canMissDisplay).toBe("4");
    expect(summary.mustAttendDisplay).toBe("16");
    expect(summary.forecastAssumption).toBe(
      "Projection assumes you attend every remaining scheduled class."
    );
  });

  it("handles below-75% requiring additional classes beyond schedule", () => {
    const snap = makeSnapshot(35, 50); // 70%, R=8 -> 43/58 = 74.14%, extra=2
    const forecast = computeRecoveryForecast(snap, 8, false);
    const reading = computeAttendanceReading(snap, 8);
    const summary = buildSubjectCardSummary(forecast, reading, "2026-12-18");

    expect(summary.statusLabel).toBe("Below target");
    expect(summary.statusTone).toBe("danger");
    expect(summary.recommendation).toBe(
      "You need 2 additional classes beyond the scheduled timetable to reach 75%."
    );
    expect(summary.classesRemainingDisplay).toBe("8");
    expect(summary.canMissDisplay).toBe("0");
    expect(summary.mustAttendDisplay).toBe("10");
    expect(summary.mustAttendNote).toBe("8 scheduled + 2 extra");
  });

  it("handles already-safe target reached (can miss all remaining)", () => {
    const snap = makeSnapshot(36, 40); // 90%, R=8 -> minAttend=0, canMiss=8
    const forecast = computeRecoveryForecast(snap, 8, false);
    const reading = computeAttendanceReading(snap, 8);
    const summary = buildSubjectCardSummary(forecast, reading, "2026-12-18");

    expect(summary.statusLabel).toBe("Target reached");
    expect(summary.statusTone).toBe("safe");
    expect(summary.recommendation).toBe(
      "You can miss all 8 remaining scheduled classes and still stay at or above 75%."
    );
    expect(summary.canMissDisplay).toBe("8");
    expect(summary.mustAttendDisplay).toBe("0");
  });

  it("handles already-above-target but still needs some future classes (On track)", () => {
    const snap = makeSnapshot(31, 40); // 77.5%, R=8 -> minAttend=5, canMiss=3
    const forecast = computeRecoveryForecast(snap, 8, false);
    const reading = computeAttendanceReading(snap, 8);
    const summary = buildSubjectCardSummary(forecast, reading, "2026-12-18");

    expect(summary.statusLabel).toBe("On track");
    expect(summary.statusTone).toBe("safe");
    expect(summary.recommendation).toBe(
      "You can miss up to 3 of your next 8 classes and stay at or above 75%."
    );
    expect(summary.canMissDisplay).toBe("3");
    expect(summary.mustAttendDisplay).toBe("5");
  });

  it("handles completed subject (OOP) without recovery instructions", () => {
    const snap = makeSnapshot(41, 50); // 82.0%
    const forecast = computeRecoveryForecast(snap, null, true);
    const reading = computeAttendanceReading(snap, 0);
    const summary = buildSubjectCardSummary(forecast, reading, null);

    expect(summary.statusLabel).toBe("Completed");
    expect(summary.statusTone).toBe("neutral");
    expect(summary.recommendation).toContain("Subject completed");
    expect(summary.recommendation).toContain("82.0%");
    expect(summary.classesRemainingDisplay).toBe("0");
    expect(summary.canMissDisplay).toBe("—");
    expect(summary.mustAttendDisplay).toBe("—");
  });

  it("handles active subject with no planned deadline", () => {
    const snap = makeSnapshot(28, 40); // 70.0%
    const forecast = computeRecoveryForecast(snap, null, false);
    const reading = computeAttendanceReading(snap, 0);
    const summary = buildSubjectCardSummary(forecast, reading, null);

    expect(summary.statusLabel).toBe("Below target");
    expect(summary.statusTone).toBe("danger");
    expect(summary.recommendation).toContain("Set a planned last teaching day");
    expect(summary.classesRemainingDisplay).toBe("—");
    expect(summary.classesRemainingNote).toBe("deadline not set");
    expect(summary.canMissDisplay).toBe("0");
    expect(summary.mustAttendDisplay).toBe("8");
  });

  it("handles missing timetable when planned deadline is set", () => {
    const snap = makeSnapshot(32, 40); // 80.0%
    const forecast = computeRecoveryForecast(snap, null, false);
    const reading = computeAttendanceReading(snap, 0);
    const summary = buildSubjectCardSummary(forecast, reading, "2026-12-18");

    expect(summary.statusLabel).toBe("On track");
    expect(summary.statusTone).toBe("safe");
    expect(summary.recommendation).toContain("No timetable entries");
    expect(summary.classesRemainingDisplay).toBe("—");
    expect(summary.classesRemainingNote).toBe("no timetable");
    expect(summary.canMissDisplay).toBe("—");
    expect(summary.mustAttendDisplay).toBe("—");
  });

  it("handles zero remaining classes (both met and below target)", () => {
    const safeSnap = makeSnapshot(32, 40);
    const safeSummary = buildSubjectCardSummary(
      computeRecoveryForecast(safeSnap, 0, false),
      computeAttendanceReading(safeSnap, 0),
      "2026-12-18"
    );
    expect(safeSummary.statusLabel).toBe("Target reached");
    expect(safeSummary.recommendation).toContain("no scheduled classes remaining");
    expect(safeSummary.classesRemainingDisplay).toBe("0");

    const lowSnap = makeSnapshot(29, 40); // needs 4 more: (29+4)/(40+4)=33/44=75%
    const lowSummary = buildSubjectCardSummary(
      computeRecoveryForecast(lowSnap, 0, false),
      computeAttendanceReading(lowSnap, 0),
      "2026-12-18"
    );
    expect(lowSummary.statusLabel).toBe("Below target");
    expect(lowSummary.recommendation).toBe(
      "No scheduled classes remain. You need 4 additional classes beyond the scheduled timetable to reach 75%."
    );
    expect(lowSummary.mustAttendDisplay).toBe("4");
  });
});

describe("simulator sentence-case formatters", () => {
  it("uses proper singular and plural grammar in future scenario results", () => {
    const snap = makeSnapshot(35, 50); // R=8, attend 7 -> 42/58 = 72.41%, furtherNeeded = ceil((4350-4200)/25)=6
    const sc1 = computeScheduleScenario(makeSnapshot(39, 50), 8, 4); // 43/58 -> furtherNeeded = 2
    expect(formatScheduleScenarioMessage(sc1!, 75, "2026-12-18")).toBe(
      "Hypothetical result: 43/58 (74.14%) — 2 more classes needed beyond 18 Dec 2026."
    );

    const scSingular = computeScheduleScenario(makeSnapshot(43, 58), 1, 0); // 43/59 -> ceil((4425-4300)/25)=5; let's get exact 1
    // Need (75*D - 100*E) in (0, 25], e.g. D=40, E=30 -> met; D=41, E=30 -> 75*41-3000=75 -> 3;
    // D=59, E=44 -> 75*59-4400 = 4425-4400 = 25 -> 1!
    const exactOne = computeScheduleScenario(makeSnapshot(44, 58), 1, 0);
    expect(formatScheduleScenarioMessage(exactOne!, 75, "2026-12-18")).toBe(
      "Hypothetical result: 44/59 (74.58%) — 1 more class needed beyond 18 Dec 2026."
    );

    const scMet = computeScheduleScenario(snap, 20, 18); // 53/70 = 75.71%
    expect(formatScheduleScenarioMessage(scMet!, 75, "2026-12-18")).toBe(
      "Hypothetical result: 53/70 (75.71%) — meets the 75% target."
    );
    expect(scSingular).not.toBeNull();
  });

  it("formats hypothetical manual simulation recovery messages cleanly", () => {
    const snap = makeSnapshot(30, 40);
    const simSafe = simulateAttendanceProjection(snap, 1, 0, 10)!;
    expect(formatHypotheticalRecoveryMessage(simSafe, 75)).toBe(
      "Meets the 75% target."
    );

    const simLow = simulateAttendanceProjection(snap, 0, 1, 10)!; // 30/41 -> needs 3
    expect(formatHypotheticalRecoveryMessage(simLow, 75)).toBe(
      "Needs 3 more consecutive classes to reach 75%."
    );

    const simUnreachable = simulateAttendanceProjection(snap, 0, 1, 2)!; // needs 3, 1 left
    expect(formatHypotheticalRecoveryMessage(simUnreachable, 75)).toBe(
      "Needs 3 more consecutive classes to reach 75% (unreachable in 1 left)."
    );
  });
});
