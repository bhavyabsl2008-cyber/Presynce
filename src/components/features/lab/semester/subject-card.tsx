"use client";

import { useState, useMemo } from "react";
import { SemesterSubject } from "@/domain/types";
import { computeAttendanceReading, simulateAttendanceProjection, computeRecoveryForecast, computeScheduleScenario } from "@/domain/attendance";
import { SemanticStatus, getStatusColor } from "@/components/ui/v2/semantic-status";
import { CompactThreshold } from "@/components/ui/v2/compact-threshold";
import Link from "next/link";
import { useStore } from "@/store";
import { format, parseISO } from "date-fns";
import { formatDateShortUtc } from "@/domain/planned-teaching-day";

export function SubjectCard({ subject }: { subject: SemesterSubject }) {
  const { student, events, records, setPlannedLastTeachingDay } = useStore();
  const [showLeaves, setShowLeaves] = useState(false);
  const [isEditingPlannedDate, setIsEditingPlannedDate] = useState(false);
  const [draftPlannedDate, setDraftPlannedDate] = useState<string>("");
  
  const subjectRecords = useMemo(() => {
    return records.filter(r => r.subjectId === subject.id && r.status === "dl").sort((a,b) => b.date.localeCompare(a.date));
  }, [records, subject.id]);

  const mlRecords = subjectRecords.filter(r => r.sourceEventId && events.some(e => e.id === r.sourceEventId && e.type === "medical_leave"));
  const dlRecords = subjectRecords.filter(r => !mlRecords.includes(r));
  const [simAttended, setSimAttended] = useState<number>(0);
  const [simSkipped, setSimSkipped] = useState<number>(0);
  const [customCount, setCustomCount] = useState<string>("");
  const [scenarioAttend, setScenarioAttend] = useState<string>("");

  const reading = computeAttendanceReading(subject.snapshot, subject.remainingClasses || 0);
  const recoveryForecast = computeRecoveryForecast(
    subject.snapshot,
    subject.remainingClasses,
    Boolean(subject.isCompleted)
  );
  const scheduleScenario =
    scenarioAttend !== "" && recoveryForecast && recoveryForecast.scheduledRemaining !== null && !recoveryForecast.isCompleted
      ? computeScheduleScenario(subject.snapshot, recoveryForecast.scheduledRemaining, Number(scenarioAttend) || 0)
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
  const projectedColor = projectedReading ? getStatusColor(projectedReading) : "text-ink-v2";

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

  return (
    <div className="border border-line bg-paper flex flex-col mb-8 relative">
      {/* Header */}
      <div className="p-4 md:p-8 flex flex-col sm:flex-row justify-between sm:items-start gap-4">
        <div>
          <h2 className="text-body-strong font-bold text-ink-v2 mb-1" style={{ fontSize: "clamp(1.5rem, 3vw, 2rem)", fontFamily: "var(--font-display)" }}>
            {subject.name}
          </h2>
          <div className="flex gap-4 text-meta font-bold tracking-[0.1em] uppercase text-ink-secondary" style={{ fontFamily: "var(--font-data)" }}>
            <span>{subject.code}</span>
            {subject.instructor && (
              <>
                <span aria-hidden>-</span>
                <span>{subject.instructor}</span>
              </>
            )}
          </div>
        </div>
        <Link 
          href={`/semester/${subject.id}`} 
          className="inline-flex items-center gap-2 text-micro font-bold tracking-[0.14em] uppercase text-ink-secondary hover:text-ink-v2 transition-colors border border-line px-4 py-2 hover:bg-surface-v2 shrink-0 sm:self-start w-full sm:w-auto text-center justify-center"
        >
          <span>EDIT / VIEW</span>
        </Link>
      </div>

      {/* Main Stats */}
      <div className="px-4 md:px-8 pb-8 flex flex-col md:flex-row md:items-end gap-8 border-b border-line">
        <div className="flex-1">
          <div className="flex justify-between items-baseline mb-4">
            <span className="text-[3rem] md:text-[4rem] font-bold tabular-nums text-ink-v2 leading-none" style={{ fontFamily: "var(--font-data)" }}>
              {reading.percentage.toFixed(1)}%
            </span>
            <div className="text-right flex flex-col items-end">
              <SemanticStatus reading={reading} className="text-body-strong" />
              <span className="text-meta font-bold tracking-[0.1em] uppercase text-ink-tertiary mt-1" style={{ fontFamily: "var(--font-data)" }}>
                  {(() => {
                    if (!subject.snapshot) return "";
                    const { ordinaryAttended, dl, ml, held } = subject.snapshot;
                    let text = `${ordinaryAttended} ATTENDED`;
                    if (dl > 0) text += ` + ${dl} DL`;
                    if (ml > 0) text += ` + ${ml} ML`;
                    return `${text} / ${held} DELIVERED`;
                  })()}{subjectRecords.length > 0 && (
                    <>
                      {' \u00B7 '}
                      <button 
                        onClick={() => setShowLeaves(!showLeaves)}
                        className="text-presynce hover:underline inline-flex items-center gap-1"
                      >
                        {dlRecords.length > 0 && `${dlRecords.length} DL`}
                        {dlRecords.length > 0 && mlRecords.length > 0 && ' \u00B7 '}
                        {mlRecords.length > 0 && `${mlRecords.length} ML`}
                        <span className="text-[10px]">▼</span>
                      </button>
                    </>
                  )}
              </span>
              <span
                data-testid="subject-last-teaching-day"
                className="text-micro font-bold tracking-[0.12em] uppercase text-ink-secondary mt-1.5"
                style={{ fontFamily: "var(--font-data)" }}
              >
                Attendance updated through: {formatDateShortUtc(subject.lastTeachingDay, "Unavailable")}
              </span>
              <div
                data-testid="subject-planned-teaching-day"
                className="flex flex-wrap items-center justify-end gap-2 mt-1.5"
                style={{ fontFamily: "var(--font-data)" }}
              >
                {!isEditingPlannedDate ? (
                  <>
                    <span className="text-micro font-bold tracking-[0.12em] uppercase text-ink-secondary">
                      Planned last teaching day: {formatDateShortUtc(subject.plannedLastTeachingDay, "Not set")}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPlannedDate(subject.plannedLastTeachingDay ?? "");
                        setIsEditingPlannedDate(true);
                      }}
                      aria-label={`Edit planned last teaching day for ${subject.name}`}
                      className="text-[10px] font-bold tracking-[0.14em] uppercase border border-line px-2 py-0.5 text-ink-secondary hover:text-ink-v2 hover:border-ink-v2 transition-colors"
                    >
                      EDIT
                    </button>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <input
                      type="date"
                      value={draftPlannedDate}
                      onChange={(e) => setDraftPlannedDate(e.target.value)}
                      aria-label={`Planned last teaching day input for ${subject.name}`}
                      className="bg-paper border border-line px-2 py-1 text-micro font-bold text-ink-v2 focus:outline-none focus:border-ink-secondary min-h-[32px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setPlannedLastTeachingDay(subject.id, draftPlannedDate.trim() || null);
                        setIsEditingPlannedDate(false);
                      }}
                      className="text-[10px] font-bold tracking-[0.14em] uppercase bg-ink-v2 text-paper px-2.5 py-1 min-h-[32px] hover:opacity-90 transition-opacity"
                    >
                      SAVE
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingPlannedDate(false)}
                      className="text-[10px] font-bold tracking-[0.14em] uppercase border border-line px-2 py-1 min-h-[32px] text-ink-tertiary hover:text-ink-v2 transition-colors"
                    >
                      CANCEL
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="w-full">
            <CompactThreshold snapshot={subject.snapshot} hoverAction={null} />
          </div>
        </div>

        {/* Immediate actionable numbers */}
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 shrink-0 min-w-[200px]">
          <div className="flex flex-col border-l-2 border-safe pl-4">
            <span className="text-micro font-bold tracking-[0.18em] uppercase text-ink-tertiary mb-1">CAN STILL MISS</span>
            <span className="text-[1.75rem] font-bold tabular-nums text-ink-v2 leading-none" style={{ fontFamily: "var(--font-data)" }}>
              {reading.canStillMiss}
            </span>
          </div>
          <div className="flex flex-col border-l-2 border-danger pl-4">
            <span className="text-micro font-bold tracking-[0.18em] uppercase text-ink-tertiary mb-1">TO REACH {subject.snapshot?.threshold || (student?.globalTarget?? 75)}%</span>
            <div className="flex items-baseline gap-2">
              <span className="text-[1.75rem] font-bold tabular-nums text-ink-v2 leading-none" style={{ fontFamily: "var(--font-data)" }}>
                {reading.classesToRecover}
              </span>
              <span className="text-meta font-bold tracking-[0.1em] uppercase text-ink-secondary">NEEDS</span>
            </div>
          </div>
        </div>
      </div>

            {showLeaves && subjectRecords.length > 0 && (
        <div className="bg-surface-v2 border-b border-line p-4 sm:p-6 flex flex-col gap-4">
          <h3 className="text-micro font-bold tracking-[0.14em] uppercase text-ink-secondary border-b border-line pb-2">Leave History Audit</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {subjectRecords.map(r => {
              const ev = r.sourceEventId ? events.find(e => e.id === r.sourceEventId) : null;
              return (
                <div key={r.id} className="flex flex-col bg-paper border border-line p-3">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-body-strong font-bold text-ink-v2">{format(parseISO(r.date), "EEE, d MMM yyyy")}</span>
                    <span className={`text-micro font-bold tracking-[0.1em] uppercase px-2 py-0.5 ${ev?.type === 'medical_leave' ? 'bg-danger-soft text-danger' : 'bg-presynce-soft text-presynce'}`}>
                      {ev?.type === 'medical_leave' ? 'MEDICAL LEAVE' : 'DUTY LEAVE'}
                    </span>
                  </div>
                  <span className="text-meta text-ink-secondary">{r.status.toUpperCase()} recorded for slot {r.slotId.substring(0, 8)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hypothetical Manual Attendance Simulator */}
      <div className="bg-surface-v2/30 flex flex-col lg:flex-row border-b border-line">
        <div className="flex-1 p-4 sm:px-6 sm:py-4 flex flex-col gap-3 border-b lg:border-b-0 lg:border-r border-line">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-micro font-bold tracking-[0.18em] uppercase text-ink-tertiary">
                HYPOTHETICAL SIMULATOR
              </span>
              {simulation?.isModified && (
                <span
                  data-testid="sim-delta"
                  className="text-[10px] font-bold tracking-[0.1em] uppercase px-2 py-0.5 border border-line bg-paper text-ink-secondary"
                  style={{ fontFamily: "var(--font-data)" }}
                >
                  {simAttended > 0 ? `+${simAttended} ATTEND` : ""}
                  {simAttended > 0 && simSkipped > 0 ? " · " : ""}
                  {simSkipped > 0 ? `-${simSkipped} BUNK` : ""}
                </span>
              )}
            </div>
            {simulation?.isModified && (
              <button
                type="button"
                onClick={resetSimulation}
                aria-label="Reset simulation"
                className="text-micro font-bold tracking-[0.14em] uppercase text-ink-secondary hover:text-ink-v2 border border-line px-3 py-1 bg-paper transition-colors"
              >
                RESET
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => applyBunk(1)}
              className="px-3 py-2 min-h-[40px] border border-line bg-paper text-micro font-bold tracking-[0.12em] uppercase text-danger hover:border-danger transition-colors"
              aria-label="Bunk 1 lecture"
            >
              -1 BUNK
            </button>
            <button
              type="button"
              onClick={() => applyBunk(2)}
              className="px-3 py-2 min-h-[40px] border border-line bg-paper text-micro font-bold tracking-[0.12em] uppercase text-danger hover:border-danger transition-colors"
              aria-label="Bunk 2 lectures"
            >
              -2 BUNK
            </button>
            <button
              type="button"
              onClick={() => applyAttend(1)}
              className="px-3 py-2 min-h-[40px] border border-line bg-paper text-micro font-bold tracking-[0.12em] uppercase text-safe hover:border-safe transition-colors"
              aria-label="Attend 1 lecture"
            >
              +1 ATTEND
            </button>
            <button
              type="button"
              onClick={() => applyAttend(2)}
              className="px-3 py-2 min-h-[40px] border border-line bg-paper text-micro font-bold tracking-[0.12em] uppercase text-safe hover:border-safe transition-colors"
              aria-label="Attend 2 lectures"
            >
              +2 ATTEND
            </button>

            <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
              <input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                placeholder="CUSTOM"
                value={customCount}
                onChange={(e) => setCustomCount(e.target.value)}
                aria-label="Custom lecture count"
                className="w-28 min-w-[7rem] min-h-[40px] bg-paper border border-line px-3 py-1.5 text-micro font-bold tracking-[0.08em] tabular-nums text-ink-v2 placeholder:text-ink-tertiary focus:outline-none focus:border-ink-secondary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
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
                className="px-3 py-2 min-h-[40px] border border-line bg-paper text-micro font-bold tracking-[0.12em] uppercase text-danger hover:border-danger transition-colors disabled:opacity-40"
              >
                BUNK
              </button>
              <button
                type="button"
                disabled={parsedCustom <= 0}
                onClick={() => {
                  applyAttend(parsedCustom);
                  setCustomCount("");
                }}
                aria-label="Apply custom attend"
                className="px-3 py-2 min-h-[40px] border border-line bg-paper text-micro font-bold tracking-[0.12em] uppercase text-safe hover:border-safe transition-colors disabled:opacity-40"
              >
                ATTEND
              </button>
            </div>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-4 flex flex-col justify-center items-end min-w-[220px] bg-paper shrink-0">
          <span className="text-[10px] font-bold tracking-[0.1em] uppercase text-ink-tertiary mb-1">
            {simulation?.isModified ? "PROJECTED (HYPOTHETICAL)" : "PROJECTED"}
          </span>
          <div className="flex items-baseline gap-2">
            <span
              data-testid="projected-percentage"
              className={`text-[1.75rem] font-bold tabular-nums leading-none ${projectedColor}`}
              style={{ fontFamily: "var(--font-data)" }}
            >
              {projectedReading ? projectedReading.percentage.toFixed(1) : "0.0"}%
            </span>
          </div>
          {simulation && (
            <span
              data-testid="projected-counts"
              className="text-micro font-bold tracking-[0.1em] uppercase text-ink-tertiary mt-1 tabular-nums"
              style={{ fontFamily: "var(--font-data)" }}
            >
              {simulation.projectedAttended} / {simulation.projectedHeld} CLASSES
            </span>
          )}
          {projectedReading && subject.snapshot && (
            <span
              data-testid="projected-recovery"
              className="text-micro font-bold tracking-[0.1em] uppercase text-ink-secondary mt-1 text-right"
              style={{ fontFamily: "var(--font-data)" }}
            >
              {projectedReading.classesToRecover === 0
                ? `TARGET ${subject.snapshot.threshold}% MET`
                : simulation && !simulation.isRecoveryPossible
                  ? `NEEDS ${projectedReading.classesToRecover} MORE IN A ROW (UNREACHABLE IN ${simulation.remainingAfterSimulation} LEFT)`
                  : `NEEDS ${projectedReading.classesToRecover} MORE IN A ROW TO REACH ${subject.snapshot.threshold}%`}
            </span>
          )}
        </div>
      </div>

      {/* Schedule-Aware Recovery Forecast */}
      {recoveryForecast && (
        <div
          data-testid="recovery-forecast"
          className="bg-surface-v2/20 border-b border-line p-4 sm:px-6 sm:py-4 flex flex-col gap-3"
          style={{ fontFamily: "var(--font-data)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-micro font-bold tracking-[0.18em] uppercase text-ink-tertiary">
              RECOVERY FORECAST
            </span>
            <span
              data-testid="forecast-considered-date"
              className="text-micro font-bold tracking-[0.12em] uppercase text-ink-secondary"
            >
              Last teaching day considered: {formatDateShortUtc(subject.plannedLastTeachingDay, "Not set")}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="flex flex-col">
              <span className="text-[10px] font-bold tracking-[0.12em] uppercase text-ink-tertiary">CURRENT</span>
              <span data-testid="forecast-current" className="text-body-strong font-bold tabular-nums text-ink-v2">
                {recoveryForecast.currentAttended}/{recoveryForecast.currentHeld} · {recoveryForecast.currentPercentage.toFixed(1)}%
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold tracking-[0.12em] uppercase text-ink-tertiary">SCHEDULED REMAINING</span>
              <span data-testid="forecast-remaining" className="text-body-strong font-bold tabular-nums text-ink-v2">
                {recoveryForecast.scheduledRemaining !== null ? recoveryForecast.scheduledRemaining : "Unavailable"}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold tracking-[0.12em] uppercase text-ink-tertiary">PROJECTED (ATTEND ALL)</span>
              <span data-testid="forecast-projected" className="text-body-strong font-bold tabular-nums text-ink-v2">
                {recoveryForecast.projectedPercentage !== null ? `${recoveryForecast.projectedPercentage.toFixed(2)}%` : "Unavailable"}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold tracking-[0.12em] uppercase text-ink-tertiary">MIN. TO ATTEND</span>
              <span data-testid="forecast-min-attend" className="text-body-strong font-bold tabular-nums text-ink-v2">
                {recoveryForecast.minScheduledToAttend !== null ? recoveryForecast.minScheduledToAttend : "—"}
              </span>
            </div>
          </div>

          <p
            data-testid="forecast-status"
            className={`text-micro font-bold tracking-[0.1em] uppercase ${
              recoveryForecast.status === "met" || recoveryForecast.status === "scheduled"
                ? "text-safe"
                : recoveryForecast.status === "unavailable" || recoveryForecast.status === "completed"
                  ? "text-ink-secondary"
                  : "text-danger"
            }`}
          >
            {recoveryForecast.status === "completed" &&
              `Subject completed — no future classes forecast. ${
                recoveryForecast.isTargetAlreadyMet
                  ? `${recoveryForecast.targetThreshold}% met.`
                  : `${recoveryForecast.targetThreshold}% not met.`
              }`}
            {recoveryForecast.status === "unavailable" &&
              (!subject.plannedLastTeachingDay
                ? "Active subject — set a planned last teaching day to forecast scheduled recovery."
                : "Forecast unavailable: no timetable entries stored for this subject.")}
            {recoveryForecast.status === "met" &&
              `${recoveryForecast.targetThreshold}% is met and stays met even if you skip every remaining scheduled class.`}
            {recoveryForecast.status === "scheduled" &&
              `${recoveryForecast.targetThreshold}% is reachable through scheduled classes: attend at least ${recoveryForecast.minScheduledToAttend} of ${recoveryForecast.scheduledRemaining}.`}
            {recoveryForecast.status === "additional" &&
              `${recoveryForecast.targetThreshold}% cannot be reached through scheduled classes alone. Additional classes required beyond ${formatDateShortUtc(subject.plannedLastTeachingDay)}: ${recoveryForecast.additionalClassesBeyondSchedule}.`}
            {recoveryForecast.status === "impossible" &&
              `${recoveryForecast.targetThreshold}% is mathematically unreachable under current assumptions.`}
          </p>

          {recoveryForecast.status !== "completed" && recoveryForecast.status !== "unavailable" && (
            <>
              <span className="text-meta text-ink-tertiary">
                Projection assumes you attend every remaining scheduled class.
              </span>

              {/* Hypothetical scenario: attend X of the remaining scheduled classes */}
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <span className="text-[10px] font-bold tracking-[0.12em] uppercase text-ink-tertiary">WHAT IF I ATTEND</span>
                <input
                  type="number"
                  min={0}
                  max={recoveryForecast.scheduledRemaining ?? 0}
                  step={1}
                  inputMode="numeric"
                  value={scenarioAttend}
                  onChange={(e) => setScenarioAttend(e.target.value)}
                  aria-label="Scheduled classes you would attend"
                  className="w-16 min-h-[36px] bg-paper border border-line px-2 text-meta font-bold tabular-nums text-ink-v2 focus:outline-none focus:border-ink-secondary"
                />
                <span className="text-[10px] font-bold tracking-[0.12em] uppercase text-ink-tertiary">
                  OF {recoveryForecast.scheduledRemaining}
                </span>
                {[
                  { label: "ALL", value: recoveryForecast.scheduledRemaining ?? 0 },
                  { label: "ALL BUT 1", value: Math.max(0, (recoveryForecast.scheduledRemaining ?? 0) - 1) },
                  { label: "ALL BUT 2", value: Math.max(0, (recoveryForecast.scheduledRemaining ?? 0) - 2) },
                  ...(recoveryForecast.minScheduledToAttend !== null
                    ? [{ label: "MINIMUM", value: recoveryForecast.minScheduledToAttend }]
                    : []),
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setScenarioAttend(String(preset.value))}
                    className="px-2.5 py-1.5 min-h-[36px] border border-line bg-paper text-[10px] font-bold tracking-[0.12em] uppercase text-ink-secondary hover:border-ink-v2 hover:text-ink-v2 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
                {scenarioAttend !== "" && (
                  <button
                    type="button"
                    onClick={() => setScenarioAttend("")}
                    className="px-2.5 py-1.5 min-h-[36px] text-[10px] font-bold tracking-[0.12em] uppercase text-ink-tertiary hover:text-ink-v2"
                  >
                    RESET
                  </button>
                )}
              </div>
              {scheduleScenario && (
                <p data-testid="forecast-scenario" className="text-micro font-bold tracking-[0.1em] uppercase text-ink-secondary">
                  Hypothetical: {scheduleScenario.attended}/{scheduleScenario.held} = {scheduleScenario.percentage.toFixed(2)}% —{" "}
                  {scheduleScenario.meetsTarget
                    ? `meets ${recoveryForecast.targetThreshold}%`
                    : scheduleScenario.furtherNeeded === null
                      ? `cannot reach ${recoveryForecast.targetThreshold}%`
                      : `${scheduleScenario.furtherNeeded} more ${scheduleScenario.furtherNeeded === 1 ? "class" : "classes"} needed beyond ${formatDateShortUtc(subject.plannedLastTeachingDay)}`}
                  . Local only; Chalkpad data is unchanged.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Best / Worst Case Outcomes */}
      <div className="bg-paper flex flex-col sm:flex-row divide-y sm:divide-y-0 sm:divide-x divide-line">
        <div className="flex-1 p-4 sm:p-6 flex flex-col">
          <span className="text-micro font-bold tracking-[0.18em] uppercase text-ink-tertiary mb-2">WORST CASE</span>
          {subject.remainingClasses !== null && subject.remainingClasses !== undefined ? (
             <div className="flex justify-between items-baseline">
                <span className="text-meta text-ink-secondary">If you skip all {subject.remainingClasses} remaining</span>
                <span className="text-xl font-bold tabular-nums text-danger" style={{ fontFamily: "var(--font-data)" }}>
                  {subject.snapshot ? (
                    subject.snapshot.held + subject.remainingClasses > 0 
                                  ? ((subject.snapshot.effectiveAttended / (subject.snapshot.held + subject.remainingClasses)) * 100).toFixed(1)
                      : "0.0"
                  ) : "0.0"}%
                </span>
             </div>
          ) : (
             <span className="text-meta text-ink-tertiary italic">Remaining timetable cannot be determined</span>
          )}
        </div>
        <div className="flex-1 p-4 sm:p-6 flex flex-col">
          <span className="text-micro font-bold tracking-[0.18em] uppercase text-ink-tertiary mb-2">BEST CASE</span>
          {subject.remainingClasses !== null && subject.remainingClasses !== undefined ? (
             <div className="flex justify-between items-baseline">
                <span className="text-meta text-ink-secondary">If you attend all {subject.remainingClasses} remaining</span>
                <span className="text-xl font-bold tabular-nums text-safe" style={{ fontFamily: "var(--font-data)" }}>
                  {subject.snapshot ? (
                    subject.snapshot.held + subject.remainingClasses > 0 
                                  ? (((subject.snapshot.effectiveAttended + subject.remainingClasses) / (subject.snapshot.held + subject.remainingClasses)) * 100).toFixed(1)
                      : "0.0"
                  ) : "0.0"}%
                </span>
             </div>
          ) : (
             <span className="text-meta text-ink-tertiary italic">Remaining timetable cannot be determined</span>
          )}
        </div>
      </div>
      {/* Projection Disclaimer */}
      {subject.remainingClasses !== null && subject.remainingClasses !== undefined && (
        <div className="bg-surface-v2/30 px-6 py-3 border-t border-line text-meta text-ink-tertiary flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>Based on current timetable & academic calendar</span>
          {(subject.exceptionsApplied?? 0) > 0 && (
            <span className="text-ink-secondary font-bold">
              Includes {subject.exceptionsApplied} schedule change{(subject.exceptionsApplied?? 0) === 1 ? '' : 's'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}








