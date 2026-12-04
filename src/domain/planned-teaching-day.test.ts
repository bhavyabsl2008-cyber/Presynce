import { describe, it, expect, beforeEach } from "vitest";
import {
  getDefaultPlannedLastTeachingDay,
  resolvePlannedLastTeachingDay,
  resolveSubjectCompleted,
  formatDateShortUtc,
  DEFAULT_SEMESTER_LAST_TEACHING_DAY,
} from "./planned-teaching-day";
import { useStore } from "@/store";
import { SyncEngine } from "@/services/sync/engine";
import { deriveSnapshot, computeAttendanceReading, computeRecoveryForecast } from "./attendance";
import { calculateRemainingClasses } from "@/lib/timetable/calendar";
import type { Subject, TimetableSlot } from "./models";

describe("planned last teaching days", () => {
  beforeEach(() => {
    useStore.getState().clearAll();
  });

  it("assigns 18 Dec default to all active subjects (CN, DBMS, Java, FEE-II, other) and null to OOP", () => {
    expect(getDefaultPlannedLastTeachingDay({ code: "CN", name: "Computer Networks", shortLabel: "CN" })).toBe(
      DEFAULT_SEMESTER_LAST_TEACHING_DAY
    );
    expect(getDefaultPlannedLastTeachingDay({ code: "DBMS", name: "Database Management Systems", shortLabel: "DBMS" })).toBe(
      DEFAULT_SEMESTER_LAST_TEACHING_DAY
    );
    expect(getDefaultPlannedLastTeachingDay({ code: "25CSE0202", name: "Programming in Java", shortLabel: "Java" })).toBe(
      DEFAULT_SEMESTER_LAST_TEACHING_DAY
    );
    expect(getDefaultPlannedLastTeachingDay({ code: "FEEII", name: "Front End Engineering-II", shortLabel: "FEE-II" })).toBe(
      DEFAULT_SEMESTER_LAST_TEACHING_DAY
    );
    expect(getDefaultPlannedLastTeachingDay({ code: "DET", name: "Differential Equations", shortLabel: "DET" })).toBe(
      DEFAULT_SEMESTER_LAST_TEACHING_DAY
    );

    // OOP is excluded from 18 Dec default
    expect(getDefaultPlannedLastTeachingDay({ code: "25CSE0204", name: "OOP", shortLabel: "OOP" })).toBeNull();
    expect(getDefaultPlannedLastTeachingDay({ code: "OOP", name: "Object Oriented Programming", shortLabel: "OOP" })).toBeNull();
  });

  it("persists manual date changes (past and future) and never resets them on resolve", () => {
    const store = useStore.getState();
    store.addSubject({
      id: "sub_cn",
      code: "CN",
      name: "Computer Networks",
      shortLabel: "CN",
      instructor: "",
      credits: 4,
    });

    // Default applied on add (18 Dec for CN)
    expect(useStore.getState().subjects[0].plannedLastTeachingDay).toBe("2026-12-18");

    // Manual future edit
    useStore.getState().setPlannedLastTeachingDay("sub_cn", "2026-12-21");
    expect(resolvePlannedLastTeachingDay(useStore.getState().subjects[0])).toBe("2026-12-21");

    // Manual past edit (allowed)
    useStore.getState().setPlannedLastTeachingDay("sub_cn", "2026-10-15");
    expect(resolvePlannedLastTeachingDay(useStore.getState().subjects[0])).toBe("2026-10-15");
    expect(formatDateShortUtc("2026-10-15")).toBe("15 Oct 2026");
  });

  it("preserves manual planned dates across Chalkpad syncs while updating Chalkpad cutoff independently", () => {
    const store = useStore.getState();
    store.addSubject({
      id: "sub_dbms",
      code: "DBMS",
      name: "Database Management Systems",
      shortLabel: "DBMS",
      instructor: "",
      credits: 4,
      baseAttendance: {
        attended: 30,
        dl: 0,
        ml: 0,
        delivered: 38,
        dataAsOf: "2026-11-10",
        lastTeachingDay: "2026-11-10",
        lastUpdated: "2026-11-10T10:00:00Z",
        source: "Chalkpad",
      },
    });
    store.setPlannedLastTeachingDay("sub_dbms", "2026-12-20");

    // Incoming Chalkpad sync updates counts & Chalkpad To date (2026-11-16)
    SyncEngine.ingest(
      [
        {
          subjectName: "Database Management Systems",
          subjectCode: "DBMS",
          delivered: 40,
          attended: 33,
          dl: 0,
          ml: 0,
          percentage: 82.5,
          dataAsOf: "2026-11-16",
          lastTeachingDay: "2026-11-16",
          source: "Chalkpad",
        },
      ],
      useStore.getState().subjects,
      useStore.getState().mergeSubjectAttendance,
      useStore.getState().addSubject
    );

    const updated = useStore.getState().subjects[0];
    expect(updated.plannedLastTeachingDay).toBe("2026-12-20"); // manual planned date untouched
    expect(updated.baseAttendance?.lastTeachingDay).toBe("2026-11-16"); // Chalkpad cutoff updated
  });

  it("does not erase manual or previous Chalkpad dates when incoming Chalkpad date is missing/invalid", () => {
    const store = useStore.getState();
    store.addSubject({
      id: "sub_java",
      code: "25CSE0202",
      name: "Programming in Java",
      shortLabel: "Java",
      instructor: "",
      credits: 4,
      baseAttendance: {
        attended: 20,
        dl: 0,
        ml: 0,
        delivered: 25,
        dataAsOf: "2026-11-20",
        lastTeachingDay: "2026-11-20",
        lastUpdated: "2026-11-20T10:00:00Z",
        source: "Chalkpad",
      },
    });
    store.setPlannedLastTeachingDay("sub_java", "2026-12-19");

    SyncEngine.ingest(
      [
        {
          subjectName: "Programming in Java",
          subjectCode: "25CSE0202",
          delivered: 26,
          attended: 21,
          dl: 0,
          ml: 0,
          percentage: 80.77,
          dataAsOf: "2026-11-21",
          lastTeachingDay: null,
          source: "Chalkpad",
        },
      ],
      useStore.getState().subjects,
      useStore.getState().mergeSubjectAttendance
    );

    const sub = useStore.getState().subjects[0];
    expect(sub.plannedLastTeachingDay).toBe("2026-12-19");
    expect(sub.baseAttendance?.lastTeachingDay).toBe("2026-11-20");
  });

  it("handles theory/practical split aggregation and leaves attendance calculations unchanged", () => {
    const store = useStore.getState();
    store.addSubject({
      id: "sub_oop",
      code: "25CSE0204",
      name: "OOP",
      shortLabel: "OOP",
      instructor: "",
      credits: 4,
      baseAttendance: {
        attended: 30,
        dl: 0,
        ml: 0,
        delivered: 36,
        dataAsOf: "2026-09-10",
        lastTeachingDay: "2026-09-10",
        lastUpdated: "2026-09-10T10:00:00Z",
        source: "Chalkpad",
      },
    });

    // OOP default remains null
    expect(resolvePlannedLastTeachingDay(useStore.getState().subjects[0])).toBeNull();

    // Theory + Practical split aggregation keeps latest Chalkpad To date without setting 18 Dec on OOP
    SyncEngine.ingest(
      [
        { subjectName: "OOP", subjectCode: "25CSE0204", delivered: 30, attended: 25, dl: 0, ml: 0, percentage: 83.33, dataAsOf: "2026-09-10", lastTeachingDay: "2026-09-09", source: "Chalkpad" },
        { subjectName: "OOP", subjectCode: "25CSE0204", delivered: 10, attended: 9, dl: 0, ml: 0, percentage: 90, dataAsOf: "2026-09-10", lastTeachingDay: "2026-09-10", source: "Chalkpad" },
      ],
      useStore.getState().subjects,
      useStore.getState().mergeSubjectAttendance
    );

    const oop: Subject = useStore.getState().subjects[0];
    expect(oop.plannedLastTeachingDay).toBeNull();
    expect(oop.baseAttendance?.delivered).toBe(40);
    expect(oop.baseAttendance?.attended).toBe(34);
    expect(oop.baseAttendance?.lastTeachingDay).toBe("2026-09-10");

    const snap = deriveSnapshot(oop, [], 75);
    const reading = computeAttendanceReading(snap, 0);
    expect(reading.percentage).toBe(85);
    expect(reading.classesToRecover).toBe(0);
  });

  it("computes schedule-aware recovery forecast up to plannedLastTeachingDay and updates when date changes", () => {
    const cn: Subject = {
      id: "sub_cn",
      code: "CN",
      name: "Computer Networks",
      shortLabel: "CN",
      instructor: "",
      credits: 4,
      baseAttendance: {
        attended: 56,
        dl: 0,
        ml: 0,
        delivered: 78,
        dataAsOf: "2026-12-02",
        lastTeachingDay: "2026-11-19",
        lastUpdated: "2026-12-02T10:00:00Z",
        source: "Chalkpad",
      },
    };
    const slots: TimetableSlot[] = [
      { id: "s1", subjectId: "sub_cn", day: "Friday", startTime: "09:00", endTime: "10:00", room: "", building: "", type: "Lecture" },
      { id: "s2", subjectId: "sub_cn", day: "Monday", startTime: "09:00", endTime: "10:00", room: "", building: "", type: "Lecture" },
      { id: "s3", subjectId: "sub_cn", day: "Wednesday", startTime: "09:00", endTime: "10:00", room: "", building: "", type: "Lecture" },
    ];
    // From Thu 2026-12-03 -> tomorrow is Fri Dec 4.
    // Between Dec 4 and Fri Dec 18: Fri 4, Mon 7, Wed 9, Fri 11, Mon 14, Wed 16, Fri 18 = 7 classes.
    const refDate = new Date(2026, 11, 3);
    const remDec18 = calculateRemainingClasses(cn, slots, "2026-12-18", refDate)!;
    expect(remDec18.remaining).toBe(7);

    // 56/78 @ 75%: classesToRecover = ceil((75*78 - 5600)/25) = ceil(250/25) = 10.
    // With 7 remaining -> 63/85 = 74.12%, additional beyond schedule = 10 - 7 = 3.
    const snap = deriveSnapshot(cn, [], 75);
    const forecast18 = computeRecoveryForecast(snap, remDec18.remaining, false)!;
    expect(forecast18.isCompleted).toBe(false);
    expect(forecast18.scheduledRemaining).toBe(7);
    expect(forecast18.projectedPercentage).toBe(74.12);
    expect(forecast18.isAchievableWithinSchedule).toBe(false);
    expect(forecast18.additionalClassesBeyondSchedule).toBe(3);

    // Extending plannedLastTeachingDay to 2026-12-23 adds Mon 14, Wed 16, Fri 18, Mon 21, Wed 23 (+5 -> 9)
    // and extending to 2026-12-25 adds Fri 25 (+1 -> 10, exact recovery)
    const remDec25 = calculateRemainingClasses(cn, slots, "2026-12-25", refDate)!;
    expect(remDec25.remaining).toBe(9); // Dec 25 is Christmas holiday!
    const remDec28 = calculateRemainingClasses(cn, slots, "2026-12-28", refDate)!;
    expect(remDec28.remaining).toBe(10); // Mon Dec 28 reaches 10
    const forecast28 = computeRecoveryForecast(snap, remDec28.remaining, false)!;
    expect(forecast28.isAchievableWithinSchedule).toBe(true);
    expect(forecast28.additionalClassesBeyondSchedule).toBe(0);
    expect(forecast28.projectedPercentage).toBe(75);
  });

  it("does not forecast future classes for completed subjects (OOP)", () => {
    const snap = {
      ordinaryAttended: 34,
      dl: 0,
      ml: 0,
      effectiveAttended: 34,
      held: 40,
      threshold: 75,
    };
    const forecast = computeRecoveryForecast(snap, 10, true)!;
    expect(forecast.isCompleted).toBe(true);
    expect(forecast.scheduledRemaining).toBe(0);
    expect(forecast.projectedPercentage).toBe(85);
  });

  it("distinguishes completed subjects (OOP) from active subjects with cleared/unset planned dates", () => {
    const store = useStore.getState();
    store.addSubject({
      id: "sub_dbms",
      code: "DBMS",
      name: "Database Management Systems",
      shortLabel: "DBMS",
      instructor: "",
      credits: 4,
    });
    store.addSubject({
      id: "sub_oop",
      code: "25CSE0204",
      name: "OOP",
      shortLabel: "OOP",
      instructor: "",
      credits: 4,
    });

    const dbmsInitial = useStore.getState().subjects[0];
    const oopInitial = useStore.getState().subjects[1];
    expect(resolveSubjectCompleted(dbmsInitial)).toBe(false);
    expect(resolveSubjectCompleted(oopInitial)).toBe(true);

    // Clearing DBMS's planned date leaves it active (NOT completed)
    useStore.getState().setPlannedLastTeachingDay("sub_dbms", null);
    const dbmsCleared = useStore.getState().subjects[0];
    expect(dbmsCleared.plannedLastTeachingDay).toBeNull();
    expect(resolveSubjectCompleted(dbmsCleared)).toBe(false);

    const activeUnsetForecast = computeRecoveryForecast(
      { ordinaryAttended: 56, dl: 0, ml: 0, effectiveAttended: 56, held: 78, threshold: 75 },
      null,
      resolveSubjectCompleted(dbmsCleared)
    )!;
    expect(activeUnsetForecast.isCompleted).toBe(false);
    expect(activeUnsetForecast.status).toBe("unavailable");
  });
});
