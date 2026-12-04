import { describe, it, expect, vi, afterEach } from "vitest";
import {
  parseCalendarDate,
  extractAttendanceUpdatedThrough,
  extractSubjectToDate,
  formatAttendanceUpdatedThrough,
  formatSubjectLastTeachingDay,
  resolveNextAttendanceUpdatedThrough,
} from "./attendance-date";
import { ChalkpadMobileService, AuthenticatedSession } from "./chalkpad-mobile";
import { SyncEngine } from "./engine";
import type { Subject } from "@/domain/models";

const REF_NOW = new Date("2026-12-01T10:00:00Z");

afterEach(() => vi.unstubAllGlobals());

describe("attendance date extraction & formatting", () => {
  it("parses ISO, Indian DD/MM/YYYY, and named-month formats consistently", () => {
    expect(parseCalendarDate("2026-11-28")).toBe("2026-11-28");
    expect(parseCalendarDate("28-11-2026")).toBe("2026-11-28");
    expect(parseCalendarDate("28/11/2026")).toBe("2026-11-28");
    expect(parseCalendarDate("04/05/2026")).toBe("2026-05-04"); // DD/MM/YYYY
    expect(parseCalendarDate("28 Nov 2026")).toBe("2026-11-28");
    expect(parseCalendarDate("28-Nov-26")).toBe("2026-11-28");
    expect(parseCalendarDate("Nov 28, 2026")).toBe("2026-11-28");
  });

  it("rejects invalid calendar dates and non-Indian MM/DD/YYYY dates", () => {
    expect(parseCalendarDate("")).toBeNull();
    expect(parseCalendarDate("2026-02-30")).toBeNull();
    expect(parseCalendarDate("32-01-2026")).toBeNull();
    expect(parseCalendarDate("11/28/2026")).toBeNull(); // invalid as DD/MM/YYYY; never flipped
    expect(parseCalendarDate("not-a-date")).toBeNull();
  });

  it("extracts the latest explicitly attendance-labeled date", () => {
    const html = `
      <div>Attendance Updated Through: 25-11-2026</div>
      <div class="tt-box-new"><span>Last Attendance Marked: 28 Nov 2026</span></div>
      <div class="tt-box-new"><span>Attendance As On: 24/11/2026</span></div>
    `;
    expect(extractAttendanceUpdatedThrough(html, REF_NOW)).toBe("2026-11-28");
  });

  it("ignores semester ranges, To Date, and footer/notice/generic dates", () => {
    const html = `
      <div>Semester: 01-08-2026 to 20-12-2026</div>
      <div>From 01/08/2026 To Date: 20/12/2026</div>
      <div>Notice Date: 05-12-2026</div>
      <div>As on: 01-12-2026</div>
      <div>Last Updated: 01-12-2026</div>
      <footer>Print Date: 01-12-2026</footer>
      <div class="tt-box-new">
        <div class="tt-period-number"><span>Java</span><span>CS101</span></div>
        Delivered : 8 Attended : 6 Total Percentage : 75
      </div>
    `;
    expect(extractAttendanceUpdatedThrough(html, REF_NOW)).toBeNull();
  });

  it("rejects clearly future dates while keeping valid earlier attendance dates", () => {
    const futureOnly = "<div>Attendance Updated Through: 25-12-2026</div>";
    expect(extractAttendanceUpdatedThrough(futureOnly, REF_NOW)).toBeNull();

    const mixed = `
      <div>Attendance Updated Through: 28-11-2026</div>
      <div>Attendance Updated Through: 25-12-2026</div>
    `;
    expect(extractAttendanceUpdatedThrough(mixed, REF_NOW)).toBe("2026-11-28");
  });

  it("returns null when HTML has no attendance date (never substitutes sync date)", () => {
    const html = `
      <div class="tt-box-new">
        <div class="tt-period-number"><span>Java</span><span>CS101</span></div>
        Delivered : 8 Attended : 2 Total Percentage : 25
      </div>
    `;
    expect(extractAttendanceUpdatedThrough(html, REF_NOW)).toBeNull();
    expect(extractAttendanceUpdatedThrough("", REF_NOW)).toBeNull();
  });

  it("preserves previously valid date on null sync and replaces on newer valid date", () => {
    // Successful sync returning null keeps previous valid date
    expect(resolveNextAttendanceUpdatedThrough("2026-11-28", null)).toBe("2026-11-28");
    expect(resolveNextAttendanceUpdatedThrough("2026-11-28", undefined)).toBe("2026-11-28");
    expect(resolveNextAttendanceUpdatedThrough("2026-11-28", "invalid")).toBe("2026-11-28");

    // Valid newly extracted date replaces older date
    expect(resolveNextAttendanceUpdatedThrough("2026-11-28", "2026-12-01")).toBe("2026-12-01");
    expect(resolveNextAttendanceUpdatedThrough(null, "2026-12-01")).toBe("2026-12-01");
    expect(resolveNextAttendanceUpdatedThrough(null, null)).toBeNull();
  });

  it("formats ISO dates in UTC without timezone day-shift and provides honest fallback", () => {
    expect(formatAttendanceUpdatedThrough("2026-11-28")).toBe("Attendance updated through 28 Nov 2026");
    expect(formatAttendanceUpdatedThrough("2026-01-01")).toBe("Attendance updated through 01 Jan 2026");
    expect(formatAttendanceUpdatedThrough(null)).toBe("Attendance updated through — Date unavailable");
    expect(formatAttendanceUpdatedThrough(undefined)).toBe("Attendance updated through — Date unavailable");
    expect(formatAttendanceUpdatedThrough("invalid")).toBe("Attendance updated through — Date unavailable");
  });

  it("propagates extracted attendanceUpdatedThrough (or null) through fetchAttendanceAuthenticated", async () => {
    const session: AuthenticatedSession = {
      userId: "u1",
      sessionId: "s1",
      roleId: "r1",
      token: "tok",
      cookieHeader: "",
    };

    const withDate =
      "<div>Attendance Updated Through: 29-11-2026</div>" +
      "<div class='tt-box-new'><div class='tt-period-number'><span>Java</span> <span>CS101</span></div>" +
      "Delivered : 8 Attended : 6 Total Percentage : 75</div>";

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ content: withDate }) })));
    const res1 = await ChalkpadMobileService.fetchAttendanceAuthenticated(session);
    expect(res1.attendanceUpdatedThrough).toBe("2026-11-29");

    const withoutDate =
      "<div>Semester: 01-08-2026 to 20-12-2026</div>" +
      "<div class='tt-box-new'><div class='tt-period-number'><span>Java</span> <span>CS101</span></div>" +
      "Delivered : 8 Attended : 6 Total Percentage : 75</div>";

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ content: withoutDate }) })));
    const res2 = await ChalkpadMobileService.fetchAttendanceAuthenticated(session);
    expect(res2.attendanceUpdatedThrough).toBeNull();
  });

  it("extracts per-subject To dates from multiple Common Page 2 cards without semester range bleed", async () => {
    const session: AuthenticatedSession = {
      userId: "u1",
      sessionId: "s1",
      roleId: "r1",
      token: "tok",
      cookieHeader: "",
    };

    const multiSubjectHtml = `
      <div>Semester: 01-08-2026 to 20-12-2026</div>
      <div class="tt-box-new">
        <div class="tt-period-number"><span>DBMS</span> <span>CS301</span></div>
        From : 01-08-2026 To : 16-11-2026 Delivered : 40 Attended : 33 Total Percentage : 82.5
      </div>
      <div class="tt-box-new">
        <div class="tt-period-number"><span>Computer Networks</span> <span>CS302</span></div>
        From : 01-08-2026 To : 19 Nov 2026 Delivered : 50 Attended : 36 Total Percentage : 72.0
      </div>
      <div class="tt-box-new">
        <div class="tt-period-number"><span>OOP</span> <span>CS201</span></div>
        Delivered : 30 Attended : 24 Total Percentage : 80.0
      </div>
    `;

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ content: multiSubjectHtml }) })));
    const res = await ChalkpadMobileService.fetchAttendanceAuthenticated(session);

    expect(res.payloads).toHaveLength(3);
    expect(res.payloads[0]).toMatchObject({ subjectName: "DBMS", lastTeachingDay: "2026-11-16" });
    expect(res.payloads[1]).toMatchObject({ subjectName: "Computer Networks", lastTeachingDay: "2026-11-19" });
    expect(res.payloads[2]).toMatchObject({ subjectName: "OOP", lastTeachingDay: null });
    expect(res.attendanceUpdatedThrough).toBe("2026-11-19");

    expect(formatSubjectLastTeachingDay(res.payloads[0].lastTeachingDay)).toBe("Last teaching day: 16 Nov");
    expect(formatSubjectLastTeachingDay(res.payloads[1].lastTeachingDay)).toBe("Last teaching day: 19 Nov");
    expect(formatSubjectLastTeachingDay(res.payloads[2].lastTeachingDay)).toBe("Last teaching day: Unavailable");
    expect(extractSubjectToDate("Delivered : 30 Attended : 24", REF_NOW)).toBeNull();
  });

  it("SyncEngine associates per-subject lastTeachingDay, preserves on missing, and updates when changed", () => {
    const subjects: Subject[] = [
      {
        id: "sub_dbms",
        code: "CS301",
        name: "DBMS",
        shortLabel: "DBMS",
        instructor: "",
        credits: 4,
        baseAttendance: {
          attended: 33,
          dl: 0,
          ml: 0,
          delivered: 40,
          dataAsOf: "2026-11-16",
          lastTeachingDay: "2026-11-16",
          lastUpdated: "2026-11-16T10:00:00Z",
          source: "Chalkpad",
        },
      },
      {
        id: "sub_cn",
        code: "CS302",
        name: "Computer Networks",
        shortLabel: "CN",
        instructor: "",
        credits: 4,
      },
    ];

    const updates = new Map<string, string | null | undefined>();
    const mergeMock = (
      id: string,
      _att: number,
      _dl: number,
      _ml: number,
      _del: number,
      _lu: string,
      _src: "OCR" | "Manual" | "System" | "Chalkpad",
      _dataAsOf?: string,
      lastTeachingDay?: string | null
    ) => {
      updates.set(id, lastTeachingDay);
    };

    SyncEngine.ingest(
      [
        // Same counts as existing, but newer To date -> updates lastTeachingDay
        { subjectName: "DBMS", subjectCode: "CS301", delivered: 40, attended: 33, dl: 0, ml: 0, percentage: 82.5, dataAsOf: "2026-11-18", lastTeachingDay: "2026-11-18", source: "Chalkpad" },
        // First import for CN -> sets 2026-11-19
        { subjectName: "Computer Networks", subjectCode: "CS302", delivered: 50, attended: 36, dl: 0, ml: 0, percentage: 72, dataAsOf: "2026-11-19", lastTeachingDay: "2026-11-19", source: "Chalkpad" },
      ],
      subjects,
      mergeMock
    );

    expect(updates.get("sub_dbms")).toBe("2026-11-18");
    expect(updates.get("sub_cn")).toBe("2026-11-19");
  });
});
