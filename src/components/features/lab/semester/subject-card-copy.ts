import type {
  AttendanceReading,
  RecoveryForecast,
  ScenarioResult,
  SimulatedAttendanceResult,
} from "@/domain/attendance";
import { formatDateShortUtc } from "@/domain/planned-teaching-day";

export type SubjectCardStatusLabel =
  | "Below target"
  | "On track"
  | "Target reached"
  | "Completed"
  | "Needs data";

export type SubjectCardTone = "safe" | "caution" | "danger" | "neutral";

export interface SubjectCardSummary {
  statusLabel: SubjectCardStatusLabel;
  statusTone: SubjectCardTone;
  recommendation: string;
  classesRemainingDisplay: string;
  classesRemainingNote: string | null;
  canMissDisplay: string;
  canMissNote: string | null;
  mustAttendDisplay: string;
  mustAttendNote: string | null;
  forecastAssumption: string;
}

function plural(n: number, singular: string, pluralWord: string): string {
  return n === 1 ? singular : pluralWord;
}

/**
 * Pure presentation mapper for Level A / Level B subject-card copy.
 * Strictly consumes the outputs of `computeRecoveryForecast` and
 * `computeAttendanceReading` without introducing parallel attendance math.
 */
export function buildSubjectCardSummary(
  forecast: RecoveryForecast | null,
  reading: AttendanceReading,
  plannedLastTeachingDay?: string | null
): SubjectCardSummary {
  if (!forecast || reading.status === "unknown") {
    return {
      statusLabel: "Needs data",
      statusTone: "neutral",
      recommendation:
        "Sync Chalkpad or add baseline attendance to view recovery guidance.",
      classesRemainingDisplay: "—",
      classesRemainingNote: null,
      canMissDisplay: "—",
      canMissNote: null,
      mustAttendDisplay: "—",
      mustAttendNote: null,
      forecastAssumption:
        "Attendance counts are required before a forecast can be calculated.",
    };
  }

  const target = forecast.targetThreshold;
  const formattedDeadline = plannedLastTeachingDay
    ? formatDateShortUtc(plannedLastTeachingDay, "")
    : "";

  if (forecast.status === "completed") {
    const pct = forecast.currentPercentage.toFixed(1);
    return {
      statusLabel: "Completed",
      statusTone: "neutral",
      recommendation: forecast.isTargetAlreadyMet
        ? `Subject completed. Final attendance is ${pct}%, meeting the ${target}% target.`
        : `Subject completed. Final attendance is ${pct}%, below the ${target}% target.`,
      classesRemainingDisplay: "0",
      classesRemainingNote: "subject completed",
      canMissDisplay: "—",
      canMissNote: "completed",
      mustAttendDisplay: "—",
      mustAttendNote: "completed",
      forecastAssumption:
        "This subject is marked completed, so no future classes are included.",
    };
  }

  if (forecast.status === "unavailable") {
    const missingDeadline = !plannedLastTeachingDay;
    const statusLabel: SubjectCardStatusLabel = forecast.isTargetAlreadyMet
      ? "On track"
      : "Below target";
    const statusTone: SubjectCardTone = forecast.isTargetAlreadyMet
      ? "safe"
      : "danger";

    const recommendation = missingDeadline
      ? forecast.isTargetAlreadyMet
        ? "Set a planned last teaching day to see how many remaining classes you can miss."
        : `Set a planned last teaching day to check if ${target}% is reachable within your remaining schedule.`
      : "No timetable entries are available for this subject, so remaining classes cannot be calculated.";

    return {
      statusLabel,
      statusTone,
      recommendation,
      classesRemainingDisplay: "—",
      classesRemainingNote: missingDeadline ? "deadline not set" : "no timetable",
      canMissDisplay: forecast.isTargetAlreadyMet ? "—" : "0",
      canMissNote: forecast.isTargetAlreadyMet
        ? missingDeadline
          ? "needs deadline"
          : "no timetable"
        : "below target",
      mustAttendDisplay: forecast.isTargetAlreadyMet
        ? "—"
        : String(forecast.totalClassesToRecover),
      mustAttendNote: forecast.isTargetAlreadyMet
        ? missingDeadline
          ? "needs deadline"
          : "no timetable"
        : "consecutive",
      forecastAssumption: missingDeadline
        ? "Set a planned last teaching day to enable schedule-aware recovery forecasts."
        : "Add timetable entries for this subject to enable schedule-aware recovery forecasts.",
    };
  }

  const remaining = forecast.scheduledRemaining ?? 0;
  const deadlineNote = formattedDeadline
    ? remaining === 0
      ? `through ${formattedDeadline}`
      : `until ${formattedDeadline}`
    : null;
  const standardAssumption =
    "Projection assumes you attend every remaining scheduled class.";

  if (forecast.status === "met") {
    const recommendation =
      remaining === 0
        ? `You have met the ${target}% target with no scheduled classes remaining.`
        : remaining === 1
          ? `You can miss your 1 remaining scheduled class and still stay at or above ${target}%.`
          : `You can miss all ${remaining} remaining scheduled classes and still stay at or above ${target}%.`;

    return {
      statusLabel: "Target reached",
      statusTone: "safe",
      recommendation,
      classesRemainingDisplay: String(remaining),
      classesRemainingNote: deadlineNote,
      canMissDisplay: String(remaining),
      canMissNote: remaining === 0 ? "none left" : "all remaining",
      mustAttendDisplay: "0",
      mustAttendNote: "target met",
      forecastAssumption: standardAssumption,
    };
  }

  if (forecast.status === "scheduled") {
    const minAttend = forecast.minScheduledToAttend ?? remaining;
    const canMiss = Math.max(0, remaining - minAttend);

    if (forecast.isTargetAlreadyMet) {
      const recommendation =
        canMiss === 0
          ? remaining === 1
            ? `Attend your 1 remaining class to stay at or above ${target}%.`
            : `Attend all ${remaining} remaining classes to stay at or above ${target}%.`
          : canMiss === 1
            ? `You can miss 1 of your next ${remaining} ${plural(remaining, "class", "classes")} and stay at or above ${target}%.`
            : `You can miss up to ${canMiss} of your next ${remaining} classes and stay at or above ${target}%.`;

      return {
        statusLabel: "On track",
        statusTone: canMiss >= 3 ? "safe" : "caution",
        recommendation,
        classesRemainingDisplay: String(remaining),
        classesRemainingNote: deadlineNote,
        canMissDisplay: String(canMiss),
        canMissNote: canMiss === 0 ? "none to spare" : "of remaining",
        mustAttendDisplay: String(minAttend),
        mustAttendNote:
          minAttend === remaining ? "all remaining" : `of next ${remaining}`,
        forecastAssumption: standardAssumption,
      };
    }

    const recommendation =
      minAttend === remaining
        ? remaining === 1
          ? `Attend your 1 remaining class to reach ${target}%.`
          : `Attend all ${remaining} remaining classes to reach ${target}%.`
        : `Attend ${minAttend} of your next ${remaining} ${plural(remaining, "class", "classes")} to reach ${target}%.`;

    return {
      statusLabel: "Below target",
      statusTone: "danger",
      recommendation,
      classesRemainingDisplay: String(remaining),
      classesRemainingNote: deadlineNote,
      canMissDisplay: String(canMiss),
      canMissNote: canMiss === 0 ? "none to spare" : "of remaining",
      mustAttendDisplay: String(minAttend),
      mustAttendNote:
        minAttend === remaining ? "all remaining" : `of next ${remaining}`,
      forecastAssumption: standardAssumption,
    };
  }

  if (forecast.status === "additional") {
    const extra = forecast.additionalClassesBeyondSchedule ?? 0;
    const extraPhrase = `${extra} additional ${plural(extra, "class", "classes")}`;
    const recommendation =
      remaining === 0
        ? `No scheduled classes remain. You need ${extraPhrase} beyond the scheduled timetable to reach ${target}%.`
        : `You need ${extraPhrase} beyond the scheduled timetable to reach ${target}%.`;

    return {
      statusLabel: "Below target",
      statusTone: "danger",
      recommendation,
      classesRemainingDisplay: String(remaining),
      classesRemainingNote: deadlineNote,
      canMissDisplay: "0",
      canMissNote: "none to spare",
      mustAttendDisplay: String(forecast.totalClassesToRecover),
      mustAttendNote:
        remaining === 0
          ? "beyond schedule"
          : `${remaining} scheduled + ${extra} extra`,
      forecastAssumption: standardAssumption,
    };
  }

  // status === "impossible"
  return {
    statusLabel: "Below target",
    statusTone: "danger",
    recommendation: `${target}% cannot be reached mathematically from the current attendance.`,
    classesRemainingDisplay: String(remaining),
    classesRemainingNote: deadlineNote,
    canMissDisplay: "0",
    canMissNote: "none to spare",
    mustAttendDisplay: "—",
    mustAttendNote: "unreachable",
    forecastAssumption: standardAssumption,
  };
}

export function formatHypotheticalRecoveryMessage(
  simulation: SimulatedAttendanceResult,
  threshold: number
): string {
  const needed = simulation.reading.classesToRecover;
  if (needed === 0) {
    return `Meets the ${threshold}% target.`;
  }
  const classWord = plural(needed, "class", "classes");
  if (!simulation.isRecoveryPossible && simulation.remainingAfterSimulation !== null) {
    return `Needs ${needed} more consecutive ${classWord} to reach ${threshold}% (unreachable in ${simulation.remainingAfterSimulation} left).`;
  }
  return `Needs ${needed} more consecutive ${classWord} to reach ${threshold}%.`;
}

export function formatScheduleScenarioMessage(
  scenario: ScenarioResult,
  targetThreshold: number,
  plannedLastTeachingDay?: string | null
): string {
  const base = `Hypothetical result: ${scenario.attended}/${scenario.held} (${scenario.percentage.toFixed(2)}%)`;
  if (scenario.meetsTarget) {
    return `${base} — meets the ${targetThreshold}% target.`;
  }
  if (scenario.furtherNeeded === null) {
    return `${base} — cannot reach ${targetThreshold}%.`;
  }
  const classWord = plural(scenario.furtherNeeded, "class", "classes");
  const deadline = formatDateShortUtc(plannedLastTeachingDay, "the planned deadline");
  return `${base} — ${scenario.furtherNeeded} more ${classWord} needed beyond ${deadline}.`;
}
