"use client";

import { useState, useMemo, useId } from "react";
import { SemesterSubject } from "@/domain/types";
import {
  computeAttendanceReading,
  simulateAttendanceProjection,
  computeRecoveryForecast,
  computeScheduleScenario,
} from "@/domain/attendance";
import { getStatusColor } from "@/components/ui/v2/semantic-status";
import { CompactThreshold } from "@/components/ui/v2/compact-threshold";
import Link from "next/link";
import { useStore } from "@/store";
import { format, parseISO } from "date-fns";
import { formatDateShortUtc } from "@/domain/planned-teaching-day";
import {
  buildSubjectCardSummary,
  formatHypotheticalRecoveryMessage,
  formatScheduleScenarioMessage,
  type SubjectCardTone,
} from "./subject-card-copy";

function getBadgeClasses(tone: SubjectCardTone): string {
  switch (tone) {
    case "safe":
      return "border-safe/40 bg-safe-soft text-safe-v1";
    case "caution":
      return "border-caution/50 bg-caution-soft text-warn-v1";
    case "danger":
      return "border-danger/40 bg-danger-soft text-danger-v1";
    default:
      return "border-line-strong bg-surface-v2 text-ink-secondary";
  }
}

function getRecommendationAccentColor(tone: SubjectCardTone): string {
  switch (tone) {
    case "safe":
      return "var(--color-safe)";
    case "caution":
      return "var(--color-caution)";
    case "danger":
      return "var(--color-danger)";
    default:
      return "var(--color-line-strong)";
  }
}

export function SubjectCard({ subject }: { subject: SemesterSubject }) {
  const { student, events, records, setPlannedLastTeachingDay } = useStore();
  const [showLeaves, setShowLeaves] = useState(false);
  const [showScenarios, setShowScenarios] = useState(false);
  const [isEditingPlannedDate, setIsEditingPlannedDate] = useState(false);
  const [draftPlannedDate, setDraftPlannedDate] = useState<string>("");

  const [simAttended, setSimAttended] = useState<number>(0);
  const [simSkipped, setSimSkipped] = useState<number>(0);
  const [customCount, setCustomCount] = useState<string>("");
  const [scenarioAttend, setScenarioAttend] = useState<string>("");

  const baseId = useId();
  const scenariosId = `${baseId}-scenarios`;
  const leavesId = `${baseId}-leaves`;
  const customInputId = `${baseId}-custom-count`;
  const futureInputId = `${baseId}-future-attend`;

  const subjectRecords = useMemo(() => {
    return records
      .filter((r) => r.subjectId === subject.id && r.status === "dl")
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [records, subject.id]);

  const mlRecords = subjectRecords.filter(
    (r) =>
      r.sourceEventId &&
      events.some((e) => e.id === r.sourceEventId && e.type === "medical_leave")
  );
  const dlRecords = subjectRecords.filter((r) => !mlRecords.includes(r));

  const recoveryForecast = computeRecoveryForecast(
    subject.snapshot,
    subject.remainingClasses,
    Boolean(subject.isCompleted)
  );
  const effectiveRemaining = recoveryForecast?.scheduledRemaining ?? 0;
  const reading = computeAttendanceReading(subject.snapshot, effectiveRemaining);

  const summary = buildSubjectCardSummary(
    recoveryForecast,
    reading,
    subject.plannedLastTeachingDay
  );

  const scheduleScenario =
    scenarioAttend !== "" &&
    recoveryForecast &&
    recoveryForecast.scheduledRemaining !== null &&
    !recoveryForecast.isCompleted
      ? computeScheduleScenario(
          subject.snapshot,
          recoveryForecast.scheduledRemaining,
          Number(scenarioAttend) || 0
        )
      : null;

  const simulation = useMemo(() => {
    return simulateAttendanceProjection(
      subject.snapshot,
      simAttended,
      simSkipped,
      subject.remainingClasses
    );
  }, [subject.snapshot, simAttended, simSkipped, subject.remainingClasses]);

  const projectedReading = simulation?.reading ?? null;
  const projectedColor = projectedReading
    ? getStatusColor(projectedReading)
    : "text-ink-v2";

  const parsedCustom = Math.max(0, Math.floor(Number(customCount) || 0));
  const applyBunk = (n: number) => {
    if (n > 0) setSimSkipped((prev) => prev + n);
  };
  const applyAttend = (n: number) => {
    if (n > 0) setSimAttended((prev) => prev + n);
  };
  const resetSimulation = () => {
    setSimAttended(0);
    setSimSkipped(0);
    setCustomCount("");
  };

  const hasActiveLocalScenario =
    Boolean(simulation?.isModified) || scenarioAttend !== "";
  const targetThreshold =
    subject.snapshot?.threshold ?? student?.globalTarget ?? 75;

  const attendedBreakdown = (() => {
    if (!subject.snapshot) return "No attendance data yet";
    const { ordinaryAttended, dl, ml, held } = subject.snapshot;
    let text = `${ordinaryAttended} attended`;
    if (dl > 0) text += ` + ${dl} DL`;
    if (ml > 0) text += ` + ${ml} ML`;
    return `${text} / ${held} delivered`;
  })();

  const forecastDeadlineText = subject.isCompleted
    ? "Completed"
    : formatDateShortUtc(subject.plannedLastTeachingDay, "Not set");

  return (
    <article
      data-testid={`subject-card-${subject.id}`}
      className="border border-line bg-paper flex flex-col mb-5 relative"
    >
      {/* ═══════════════════════════════════════════════════════════════
          LEVEL A — Essential decision summary (always visible)
      ═══════════════════════════════════════════════════════════════ */}
      <div className="p-4 sm:p-6 flex flex-col gap-5 border-b border-line">
        {/* Top row: Subject identity + status + Edit/View */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h2
                className="font-bold text-ink-v2 leading-tight break-words"
                style={{
                  fontSize: "clamp(1.25rem, 2.5vw, 1.625rem)",
                  fontFamily: "var(--font-display)",
                }}
              >
                {subject.name}
              </h2>
              <span
                data-testid="subject-status"
                className={`inline-flex items-center px-2.5 py-0.5 border text-micro font-bold tracking-[0.06em] whitespace-nowrap ${getBadgeClasses(summary.statusTone)}`}
                style={{ fontFamily: "var(--font-data)" }}
              >
                {summary.statusLabel}
              </span>
            </div>
            <div
              className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-micro font-bold tracking-[0.12em] uppercase text-ink-secondary mt-1"
              style={{ fontFamily: "var(--font-data)" }}
            >
              <span>{subject.code}</span>
              {subject.instructor && (
                <>
                  <span aria-hidden>·</span>
                  <span>{subject.instructor}</span>
                </>
              )}
            </div>
          </div>

          <Link
            href={`/semester/${subject.id}`}
            className="inline-flex items-center justify-center min-h-[38px] text-micro font-bold tracking-[0.14em] uppercase text-ink-secondary hover:text-ink-v2 transition-colors border border-line px-3.5 py-1.5 hover:bg-surface-v2 shrink-0 self-start"
            style={{ fontFamily: "var(--font-data)" }}
          >
            Edit / View
          </Link>
        </div>

        {/* Dominant attendance reading + compact metric strip */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          {/* Dominant percentage & counts */}
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 mb-2">
              <span
                data-testid="subject-percentage"
                className="text-[2.75rem] sm:text-[3.5rem] font-bold tabular-nums text-ink-v2 leading-none tracking-tight"
                style={{ fontFamily: "var(--font-data)" }}
              >
                {reading.percentage.toFixed(1)}%
              </span>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-ink-secondary tabular-nums">
                <span data-testid="subject-counts">{attendedBreakdown}</span>
                {subjectRecords.length > 0 && (
                  <>
                    <span aria-hidden className="text-ink-tertiary">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLeaves(!showLeaves)}
                      aria-expanded={showLeaves}
                      aria-controls={leavesId}
                      className="text-presynce hover:underline inline-flex items-center gap-1 font-medium min-h-[32px] px-1"
                    >
                      {dlRecords.length > 0 && `${dlRecords.length} DL`}
                      {dlRecords.length > 0 && mlRecords.length > 0 && " · "}
                      {mlRecords.length > 0 && `${mlRecords.length} ML`}
                      <span className="text-[10px]" aria-hidden>
                        {showLeaves ? "▲" : "▼"}
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="w-full">
              <CompactThreshold
                snapshot={subject.snapshot}
                remainingClasses={effectiveRemaining}
                hoverAction={null}
              />
            </div>
          </div>

          {/* Compact grouped decision metrics */}
          <div
            data-testid="subject-metrics"
            className="grid grid-cols-3 border border-line bg-surface-v2/60 divide-x divide-line shrink-0 lg:min-w-[330px]"
          >
            <div className="px-3 py-2.5 flex flex-col justify-start min-w-0">
              <span
                className="text-[10px] font-bold tracking-[0.14em] uppercase text-ink-secondary leading-tight"
                style={{ fontFamily: "var(--font-data)" }}
              >
                Remaining
              </span>
              <span
                data-testid="metric-remaining"
                className="text-[1.375rem] sm:text-[1.5rem] font-bold tabular-nums text-ink-v2 leading-tight mt-1"
                style={{ fontFamily: "var(--font-data)" }}
              >
                {summary.classesRemainingDisplay}
              </span>
              {summary.classesRemainingNote && (
                <span className="text-[11px] text-ink-secondary leading-tight mt-0.5 break-words">
                  {summary.classesRemainingNote}
                </span>
              )}
            </div>

            <div className="px-3 py-2.5 flex flex-col justify-start min-w-0">
              <span
                className="text-[10px] font-bold tracking-[0.14em] uppercase text-ink-secondary leading-tight"
                style={{ fontFamily: "var(--font-data)" }}
              >
                Can miss
              </span>
              <span
                data-testid="metric-can-miss"
                className="text-[1.375rem] sm:text-[1.5rem] font-bold tabular-nums text-ink-v2 leading-tight mt-1"
                style={{ fontFamily: "var(--font-data)" }}
              >
                {summary.canMissDisplay}
              </span>
              {summary.canMissNote && (
                <span className="text-[11px] text-ink-secondary leading-tight mt-0.5 break-words">
                  {summary.canMissNote}
                </span>
              )}
            </div>

            <div className="px-3 py-2.5 flex flex-col justify-start min-w-0">
              <span
                className="text-[10px] font-bold tracking-[0.14em] uppercase text-ink-secondary leading-tight"
                style={{ fontFamily: "var(--font-data)" }}
              >
                Must attend
              </span>
              <span
                data-testid="metric-must-attend"
                className="text-[1.375rem] sm:text-[1.5rem] font-bold tabular-nums text-ink-v2 leading-tight mt-1"
                style={{ fontFamily: "var(--font-data)" }}
              >
                {summary.mustAttendDisplay}
              </span>
              {summary.mustAttendNote && (
                <span className="text-[11px] text-ink-secondary leading-tight mt-0.5 break-words">
                  {summary.mustAttendNote}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Second most prominent element: plain-language recovery recommendation */}
        <p
          data-testid="subject-recommendation"
          className="border-l-2 pl-3.5 py-0.5 text-body-strong font-semibold text-ink-v2 leading-snug"
          style={{ borderLeftColor: getRecommendationAccentColor(summary.statusTone) }}
        >
          {summary.recommendation}
        </p>
      </div>

      {/* Expandable Leave History Audit (triggered from DL/ML count) */}
      {subjectRecords.length > 0 && (
        <div
          id={leavesId}
          role="region"
          aria-label={`Leave history for ${subject.name}`}
          hidden={!showLeaves}
          className={
            showLeaves
              ? "bg-surface-v2 border-b border-line p-4 sm:px-6 flex flex-col gap-3"
              : undefined
          }
        >
          {showLeaves && (
            <>
              <h3
                className="text-micro font-bold tracking-[0.14em] uppercase text-ink-secondary border-b border-line pb-2"
                style={{ fontFamily: "var(--font-data)" }}
              >
                Leave history audit
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {subjectRecords.map((r) => {
                  const ev = r.sourceEventId
                    ? events.find((e) => e.id === r.sourceEventId)
                    : null;
                  return (
                    <div
                      key={r.id}
                      className="flex flex-col bg-paper border border-line p-3"
                    >
                      <div className="flex justify-between items-center gap-2 mb-1">
                        <span className="text-meta font-semibold text-ink-v2">
                          {format(parseISO(r.date), "EEE, d MMM yyyy")}
                        </span>
                        <span
                          className={`text-micro font-bold tracking-[0.1em] uppercase px-2 py-0.5 ${
                            ev?.type === "medical_leave"
                              ? "bg-danger-soft text-danger-v1"
                              : "bg-presynce-soft text-presynce"
                          }`}
                          style={{ fontFamily: "var(--font-data)" }}
                        >
                          {ev?.type === "medical_leave"
                            ? "Medical leave"
                            : "Duty leave"}
                        </span>
                      </div>
                      <span className="text-meta text-ink-secondary">
                        Recorded as {r.status.toUpperCase()} for slot{" "}
                        {r.slotId.substring(0, 8)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          LEVEL B — Supporting dates & forecast assumption (secondary)
      ═══════════════════════════════════════════════════════════════ */}
      <div className="bg-surface-v2/40 border-b border-line px-4 sm:px-6 py-3.5 flex flex-col gap-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Actual Chalkpad cutoff (visually distinct from planned deadline) */}
          <div className="border border-line bg-surface-v2 px-3 py-2.5 flex flex-col gap-0.5">
            <span
              className="text-[10px] font-bold tracking-[0.14em] uppercase text-ink-secondary"
              style={{ fontFamily: "var(--font-data)" }}
            >
              Actual attendance record
            </span>
            <span
              data-testid="subject-last-teaching-day"
              className="text-meta text-ink-secondary"
            >
              Attendance updated through:{" "}
              <strong
                className="font-semibold text-ink-v2 tabular-nums whitespace-nowrap"
                style={{ fontFamily: "var(--font-data)" }}
              >
                {formatDateShortUtc(subject.lastTeachingDay, "Unavailable")}
              </strong>
            </span>
          </div>

          {/* Planned last teaching day (editable) + considered forecast deadline */}
          <div className="border border-line bg-paper px-3 py-2.5 flex flex-col gap-1.5">
            <span
              className="text-[10px] font-bold tracking-[0.14em] uppercase text-ink-secondary"
              style={{ fontFamily: "var(--font-data)" }}
            >
              Planned schedule deadline
            </span>

            <div
              data-testid="subject-planned-teaching-day"
              className="flex flex-wrap items-center justify-between gap-2"
            >
              {!isEditingPlannedDate ? (
                <>
                  <span className="text-meta text-ink-secondary">
                    Planned last teaching day:{" "}
                    <strong
                      className="font-semibold text-ink-v2 tabular-nums whitespace-nowrap"
                      style={{ fontFamily: "var(--font-data)" }}
                    >
                      {formatDateShortUtc(
                        subject.plannedLastTeachingDay,
                        "Not set"
                      )}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPlannedDate(subject.plannedLastTeachingDay ?? "");
                      setIsEditingPlannedDate(true);
                    }}
                    aria-label={`Edit planned last teaching day for ${subject.name}`}
                    className="min-h-[36px] px-3 py-1 text-micro font-bold tracking-[0.12em] uppercase border border-line bg-surface-v2 text-ink-secondary hover:text-ink-v2 hover:border-ink-v2 transition-colors"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    Edit
                  </button>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2 w-full">
                  <input
                    type="date"
                    value={draftPlannedDate}
                    onChange={(e) => setDraftPlannedDate(e.target.value)}
                    aria-label={`Planned last teaching day input for ${subject.name}`}
                    className="bg-paper border border-line-strong px-2.5 py-1 text-meta text-ink-v2 min-h-[36px] tabular-nums"
                    style={{ fontFamily: "var(--font-data)" }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPlannedLastTeachingDay(
                        subject.id,
                        draftPlannedDate.trim() || null
                      );
                      setIsEditingPlannedDate(false);
                    }}
                    className="min-h-[36px] px-3 py-1 text-micro font-bold tracking-[0.12em] uppercase bg-ink-v2 text-paper hover:opacity-90 transition-opacity"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingPlannedDate(false)}
                    className="min-h-[36px] px-3 py-1 text-micro font-bold tracking-[0.12em] uppercase border border-line bg-paper text-ink-secondary hover:text-ink-v2 transition-colors"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            <span
              data-testid="forecast-considered-date"
              className="text-meta text-ink-secondary"
            >
              Forecast deadline:{" "}
              <span
                className="font-medium text-ink-v2 tabular-nums whitespace-nowrap"
                style={{ fontFamily: "var(--font-data)" }}
              >
                {forecastDeadlineText}
              </span>
            </span>
          </div>
        </div>

        <p
          data-testid="forecast-assumption"
          className="text-meta text-ink-secondary leading-snug"
        >
          {summary.forecastAssumption}
        </p>
      </div>

      {/* ═══════════════════════════════════════════════════════════════
          LEVEL C — Progressive disclosure (detailed forecast + simulators)
      ═══════════════════════════════════════════════════════════════ */}
      <button
        type="button"
        data-testid="toggle-scenarios"
        aria-expanded={showScenarios}
        aria-controls={scenariosId}
        onClick={() => setShowScenarios((prev) => !prev)}
        className="w-full min-h-[44px] px-4 sm:px-6 py-2.5 bg-paper hover:bg-surface-v2 transition-colors flex items-center justify-between gap-3 text-left"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <span
            className="text-micro font-bold tracking-[0.14em] uppercase text-ink-v2"
            style={{ fontFamily: "var(--font-data)" }}
          >
            {showScenarios ? "Hide scenarios" : "Explore scenarios"}
          </span>
          <span className="text-meta text-ink-secondary">
            Detailed forecast &amp; simulators
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {hasActiveLocalScenario && (
            <span
              className="text-[10px] font-bold tracking-[0.1em] uppercase px-2 py-0.5 border border-line-strong bg-surface-v2 text-ink-secondary"
              style={{ fontFamily: "var(--font-data)" }}
            >
              Active scenario
            </span>
          )}
          <span
            aria-hidden
            className="text-body-strong font-bold text-ink-secondary leading-none"
            style={{ fontFamily: "var(--font-data)" }}
          >
            {showScenarios ? "−" : "+"}
          </span>
        </div>
      </button>

      <div
        id={scenariosId}
        role="region"
        aria-label={`Detailed forecast and scenarios for ${subject.name}`}
        hidden={!showScenarios}
        data-testid="scenarios-panel"
        className={
          showScenarios
            ? "border-t border-line bg-surface-v2/30 flex flex-col divide-y divide-line"
            : undefined
        }
      >
        {showScenarios && (
          <>
          {/* 1. Detailed forecast projections */}
          {recoveryForecast && (
            <div
              data-testid="recovery-forecast"
              className="p-4 sm:px-6 sm:py-5 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3
                  className="text-micro font-bold tracking-[0.16em] uppercase text-ink-secondary"
                  style={{ fontFamily: "var(--font-data)" }}
                >
                  Detailed forecast
                </h3>
                <span className="text-meta text-ink-secondary">
                  Forecast deadline: {forecastDeadlineText}
                </span>
              </div>

              <div
                className={`grid grid-cols-1 sm:grid-cols-3 ${
                  recoveryForecast.status === "additional" &&
                  (recoveryForecast.additionalClassesBeyondSchedule ?? 0) > 0
                    ? "lg:grid-cols-4"
                    : ""
                } gap-3`}
              >
                {/* Projected (attend all remaining) */}
                <div className="border border-line bg-paper p-3 flex flex-col gap-1">
                  <span
                    className="text-[10px] font-bold tracking-[0.14em] uppercase text-ink-secondary"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    Projected (attend all)
                  </span>
                  <span
                    data-testid="forecast-projected"
                    className="text-xl font-bold tabular-nums text-ink-v2"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    {recoveryForecast.projectedPercentage !== null
                      ? `${recoveryForecast.projectedPercentage.toFixed(2)}%`
                      : "Unavailable"}
                  </span>
                  <span className="text-meta text-ink-secondary">
                    {recoveryForecast.isCompleted
                      ? "Final recorded attendance"
                      : recoveryForecast.scheduledRemaining !== null
                        ? `Attending all ${recoveryForecast.scheduledRemaining} remaining`
                        : "Schedule unavailable"}
                  </span>
                </div>

                {/* Best case */}
                <div className="border border-line bg-paper p-3 flex flex-col gap-1">
                  <span
                    className="text-[10px] font-bold tracking-[0.14em] uppercase text-ink-secondary"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    Best case
                  </span>
                  <span
                    data-testid="forecast-best-case"
                    className="text-xl font-bold tabular-nums text-safe-v1"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    {recoveryForecast.isCompleted
                      ? `${reading.percentage.toFixed(1)}%`
                      : recoveryForecast.scheduledRemaining !== null
                        ? `${reading.bestCasePercentage.toFixed(1)}%`
                        : "Unavailable"}
                  </span>
                  <span className="text-meta text-ink-secondary">
                    {recoveryForecast.isCompleted
                      ? "No future classes left"
                      : recoveryForecast.scheduledRemaining !== null
                        ? `If you attend all ${recoveryForecast.scheduledRemaining}`
                        : "Remaining timetable unavailable"}
                  </span>
                </div>

                {/* Worst case */}
                <div className="border border-line bg-paper p-3 flex flex-col gap-1">
                  <span
                    className="text-[10px] font-bold tracking-[0.14em] uppercase text-ink-secondary"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    Worst case
                  </span>
                  <span
                    data-testid="forecast-worst-case"
                    className="text-xl font-bold tabular-nums text-danger-v1"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    {recoveryForecast.isCompleted
                      ? `${reading.percentage.toFixed(1)}%`
                      : recoveryForecast.scheduledRemaining !== null
                        ? `${reading.worstCasePercentage.toFixed(1)}%`
                        : "Unavailable"}
                  </span>
                  <span className="text-meta text-ink-secondary">
                    {recoveryForecast.isCompleted
                      ? "No future classes left"
                      : recoveryForecast.scheduledRemaining !== null
                        ? `If you skip all ${recoveryForecast.scheduledRemaining}`
                        : "Remaining timetable unavailable"}
                  </span>
                </div>

                {/* Additional classes required beyond schedule */}
                {recoveryForecast.status === "additional" &&
                  (recoveryForecast.additionalClassesBeyondSchedule ?? 0) > 0 && (
                    <div className="border border-danger/40 bg-danger-soft/40 p-3 flex flex-col gap-1">
                      <span
                        className="text-[10px] font-bold tracking-[0.14em] uppercase text-danger-v1"
                        style={{ fontFamily: "var(--font-data)" }}
                      >
                        Beyond schedule
                      </span>
                      <span
                        data-testid="forecast-additional"
                        className="text-xl font-bold tabular-nums text-danger-v1"
                        style={{ fontFamily: "var(--font-data)" }}
                      >
                        +{recoveryForecast.additionalClassesBeyondSchedule}
                      </span>
                      <span className="text-meta text-ink-secondary">
                        Extra{" "}
                        {recoveryForecast.additionalClassesBeyondSchedule === 1
                          ? "class"
                          : "classes"}{" "}
                        past{" "}
                        {formatDateShortUtc(
                          subject.plannedLastTeachingDay,
                          "deadline"
                        )}
                      </span>
                    </div>
                  )}
              </div>

              {!recoveryForecast.isCompleted &&
                recoveryForecast.scheduledRemaining !== null && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-meta text-ink-secondary">
                    <span>
                      Based on current timetable and academic calendar.
                    </span>
                    {(subject.exceptionsApplied ?? 0) > 0 && (
                      <span className="font-medium text-ink-v2">
                        Includes {subject.exceptionsApplied} schedule{" "}
                        {(subject.exceptionsApplied ?? 0) === 1
                          ? "change"
                          : "changes"}
                        .
                      </span>
                    )}
                  </div>
                )}
            </div>
          )}

          {/* 2. Consolidated simulator area */}
          <div className="p-4 sm:px-6 sm:py-5 flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h3
                className="text-micro font-bold tracking-[0.16em] uppercase text-ink-secondary"
                style={{ fontFamily: "var(--font-data)" }}
              >
                Attendance simulators
              </h3>
              <p className="text-meta text-ink-secondary">
                Both tools run locally for planning and never modify your saved
                Chalkpad attendance.
              </p>
            </div>

            {/* Simulator A — Adjust current hypothetical attendance */}
            <div
              data-testid="simulator-adjust-current"
              className="border border-line bg-paper flex flex-col lg:flex-row"
            >
              <div className="flex-1 p-4 flex flex-col gap-3 border-b lg:border-b-0 lg:border-r border-line">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-meta font-semibold text-ink-v2">
                        A. Adjust current hypothetical attendance
                      </h4>
                      {simulation?.isModified && (
                        <span
                          data-testid="sim-delta"
                          className="text-[10px] font-bold tracking-[0.1em] uppercase px-2 py-0.5 border border-line-strong bg-surface-v2 text-ink-secondary"
                          style={{ fontFamily: "var(--font-data)" }}
                        >
                          {simAttended > 0 ? `+${simAttended} attend` : ""}
                          {simAttended > 0 && simSkipped > 0 ? " · " : ""}
                          {simSkipped > 0 ? `-${simSkipped} bunk` : ""}
                        </span>
                      )}
                    </div>
                    <p className="text-meta text-ink-secondary mt-0.5">
                      Add hypothetical attended or skipped lectures directly to
                      your current count (local only).
                    </p>
                  </div>

                  {simulation?.isModified && (
                    <button
                      type="button"
                      onClick={resetSimulation}
                      aria-label="Reset current attendance simulation"
                      className="min-h-[36px] px-3 py-1 text-micro font-bold tracking-[0.12em] uppercase text-ink-secondary hover:text-ink-v2 border border-line bg-surface-v2 transition-colors shrink-0"
                      style={{ fontFamily: "var(--font-data)" }}
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => applyBunk(1)}
                    className="px-3 py-2 min-h-[40px] border border-line bg-surface-v2/50 text-micro font-bold tracking-[0.12em] uppercase text-danger-v1 hover:border-danger transition-colors"
                    style={{ fontFamily: "var(--font-data)" }}
                    aria-label="Bunk 1 lecture"
                  >
                    -1 Bunk
                  </button>
                  <button
                    type="button"
                    onClick={() => applyBunk(2)}
                    className="px-3 py-2 min-h-[40px] border border-line bg-surface-v2/50 text-micro font-bold tracking-[0.12em] uppercase text-danger-v1 hover:border-danger transition-colors"
                    style={{ fontFamily: "var(--font-data)" }}
                    aria-label="Bunk 2 lectures"
                  >
                    -2 Bunk
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAttend(1)}
                    className="px-3 py-2 min-h-[40px] border border-line bg-surface-v2/50 text-micro font-bold tracking-[0.12em] uppercase text-safe-v1 hover:border-safe transition-colors"
                    style={{ fontFamily: "var(--font-data)" }}
                    aria-label="Attend 1 lecture"
                  >
                    +1 Attend
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAttend(2)}
                    className="px-3 py-2 min-h-[40px] border border-line bg-surface-v2/50 text-micro font-bold tracking-[0.12em] uppercase text-safe-v1 hover:border-safe transition-colors"
                    style={{ fontFamily: "var(--font-data)" }}
                    aria-label="Attend 2 lectures"
                  >
                    +2 Attend
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <label htmlFor={customInputId} className="sr-only">
                      Custom lecture count
                    </label>
                    <input
                      id={customInputId}
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      placeholder="Custom"
                      value={customCount}
                      onChange={(e) => setCustomCount(e.target.value)}
                      aria-label="Custom lecture count"
                      className="w-24 min-h-[40px] bg-paper border border-line-strong px-2.5 py-1.5 text-meta tabular-nums text-ink-v2 placeholder:text-ink-secondary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      style={{ fontFamily: "var(--font-data)" }}
                    />
                    <button
                      type="button"
                      disabled={parsedCustom <= 0}
                      onClick={() => {
                        applyBunk(parsedCustom);
                        setCustomCount("");
                      }}
                      aria-label="Apply custom bunk"
                      className="px-3 py-2 min-h-[40px] border border-line bg-surface-v2/50 text-micro font-bold tracking-[0.12em] uppercase text-danger-v1 hover:border-danger transition-colors disabled:opacity-40"
                      style={{ fontFamily: "var(--font-data)" }}
                    >
                      Bunk
                    </button>
                    <button
                      type="button"
                      disabled={parsedCustom <= 0}
                      onClick={() => {
                        applyAttend(parsedCustom);
                        setCustomCount("");
                      }}
                      aria-label="Apply custom attend"
                      className="px-3 py-2 min-h-[40px] border border-line bg-surface-v2/50 text-micro font-bold tracking-[0.12em] uppercase text-safe-v1 hover:border-safe transition-colors disabled:opacity-40"
                      style={{ fontFamily: "var(--font-data)" }}
                    >
                      Attend
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-4 flex flex-col justify-center lg:items-end lg:min-w-[230px] bg-surface-v2/50 shrink-0">
                <span
                  className="text-[10px] font-bold tracking-[0.12em] uppercase text-ink-secondary mb-1"
                  style={{ fontFamily: "var(--font-data)" }}
                >
                  {simulation?.isModified
                    ? "Hypothetical result"
                    : "Current baseline"}
                </span>
                <span
                  data-testid="projected-percentage"
                  className={`text-[1.75rem] font-bold tabular-nums leading-none ${projectedColor}`}
                  style={{ fontFamily: "var(--font-data)" }}
                >
                  {projectedReading
                    ? projectedReading.percentage.toFixed(1)
                    : "0.0"}
                  %
                </span>
                {simulation && (
                  <span
                    data-testid="projected-counts"
                    className="text-meta text-ink-secondary mt-1 tabular-nums"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    {simulation.projectedAttended} / {simulation.projectedHeld}{" "}
                    classes
                  </span>
                )}
                {simulation && subject.snapshot && (
                  <span
                    data-testid="projected-recovery"
                    className="text-meta text-ink-secondary mt-1 lg:text-right leading-snug"
                  >
                    {formatHypotheticalRecoveryMessage(
                      simulation,
                      targetThreshold
                    )}
                  </span>
                )}
              </div>
            </div>

            {/* Simulator B — Model future scheduled attendance */}
            <div
              data-testid="simulator-model-future"
              className="border border-line bg-paper p-4 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="text-meta font-semibold text-ink-v2">
                    B. Model future attendance
                  </h4>
                  <p className="text-meta text-ink-secondary mt-0.5">
                    Keep your current attendance fixed and choose how many of
                    your remaining scheduled classes you plan to attend.
                  </p>
                </div>

                {scenarioAttend !== "" && (
                  <button
                    type="button"
                    onClick={() => setScenarioAttend("")}
                    aria-label="Reset future attendance model"
                    className="min-h-[36px] px-3 py-1 text-micro font-bold tracking-[0.12em] uppercase text-ink-secondary hover:text-ink-v2 border border-line bg-surface-v2 transition-colors shrink-0"
                    style={{ fontFamily: "var(--font-data)" }}
                  >
                    Reset
                  </button>
                )}
              </div>

              {recoveryForecast &&
              !recoveryForecast.isCompleted &&
              recoveryForecast.scheduledRemaining !== null ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor={futureInputId}
                      className="text-meta text-ink-secondary"
                    >
                      Attend
                    </label>
                    <input
                      id={futureInputId}
                      type="number"
                      min={0}
                      max={recoveryForecast.scheduledRemaining}
                      step={1}
                      inputMode="numeric"
                      value={scenarioAttend}
                      onChange={(e) => setScenarioAttend(e.target.value)}
                      aria-label="Scheduled classes you would attend"
                      className="w-20 min-h-[40px] bg-paper border border-line-strong px-2.5 py-1.5 text-meta font-semibold tabular-nums text-ink-v2"
                      style={{ fontFamily: "var(--font-data)" }}
                    />
                    <span className="text-meta text-ink-secondary mr-1">
                      of {recoveryForecast.scheduledRemaining} remaining
                    </span>

                    {[
                      {
                        label: "All",
                        value: recoveryForecast.scheduledRemaining,
                      },
                      {
                        label: "All but 1",
                        value: Math.max(
                          0,
                          recoveryForecast.scheduledRemaining - 1
                        ),
                      },
                      {
                        label: "All but 2",
                        value: Math.max(
                          0,
                          recoveryForecast.scheduledRemaining - 2
                        ),
                      },
                      ...(recoveryForecast.minScheduledToAttend !== null
                        ? [
                            {
                              label: "Minimum",
                              value: recoveryForecast.minScheduledToAttend,
                            },
                          ]
                        : []),
                    ].map((preset) => {
                      const isSelected =
                        scenarioAttend !== "" &&
                        Number(scenarioAttend) === preset.value;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setScenarioAttend(String(preset.value))}
                          className={`px-3 py-2 min-h-[40px] border text-micro font-bold tracking-[0.1em] uppercase transition-colors ${
                            isSelected
                              ? "border-ink-v2 bg-ink-v2 text-paper"
                              : "border-line bg-surface-v2/50 text-ink-secondary hover:border-ink-v2 hover:text-ink-v2"
                          }`}
                          style={{ fontFamily: "var(--font-data)" }}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {scheduleScenario && (
                    <p
                      data-testid="forecast-scenario"
                      className="text-meta font-medium border-l-2 pl-3 py-1 bg-surface-v2/60 text-ink-v2"
                      style={{
                        borderLeftColor: scheduleScenario.meetsTarget
                          ? "var(--color-safe)"
                          : "var(--color-danger)",
                      }}
                    >
                      {formatScheduleScenarioMessage(
                        scheduleScenario,
                        recoveryForecast.targetThreshold,
                        subject.plannedLastTeachingDay
                      )}{" "}
                      <span className="text-ink-secondary font-normal">
                        Local only; saved attendance is unchanged.
                      </span>
                    </p>
                  )}
                </>
              ) : (
                <p
                  data-testid="future-model-unavailable"
                  className="text-meta text-ink-secondary"
                >
                  {recoveryForecast?.isCompleted
                    ? "This subject is marked completed, so future scheduled classes cannot be modeled."
                    : !subject.plannedLastTeachingDay
                      ? "Set a planned last teaching day to model future scheduled attendance."
                      : "Timetable entries are needed to model future scheduled attendance."}
                </p>
              )}
            </div>
          </div>
          </>
        )}
      </div>
    </article>
  );
}
