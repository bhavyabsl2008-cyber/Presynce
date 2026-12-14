import type { Subject, TimetableSlot, DayOfWeek } from "@/domain/models";

const days: DayOfWeek[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
export const finalWeekDates = days.map((_, i) => `2026-12-${14 + i}`);

function matches(subject: Subject, aliases: string[]) {
  return [subject.code, subject.shortLabel, subject.name].some(value =>
    aliases.includes((value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")));
}

export function completedFinalWeekCN(subject: Subject, batch?: string | null) {
  return batch === "G6" && matches(subject, ["CN", "24CSE0215", "COMPUTERNETWORKS"]);
}

export function finalWeekSlots(date: string, subjects: Subject[], batch?: string | null): TimetableSlot[] | undefined {
  const index = finalWeekDates.indexOf(date);
  if (batch !== "G6" || index < 0) return undefined;
  if (index === 4) return [];
  const slots: TimetableSlot[] = [];
  for (const subject of subjects) {
    const first = matches(subject, ["DBMS", "24CSE0209", "DATABASEMANAGEMENTSYSTEMS"]) ? 9
      : matches(subject, ["FEEII", "FEE2", "25CSE0203", "FRONTENDENGINEERINGII"]) ? 11
      : matches(subject, ["JAVA", "25CSE0202", "PROGRAMMINGINJAVA"]) ? 14 : null;
    if (first === null) continue;
    for (const hour of [first, first + 1]) {
      slots.push({ id: `g6-${date}-${subject.id}-${hour}`, subjectId: subject.id, day: days[index],
        startTime: String(hour).padStart(2, "0") + ":00", endTime: String(hour + 1).padStart(2, "0") + ":00",
        room: "TG 210", building: "", type: "Lecture" });
    }
  }
  return slots.sort((a, b) => a.startTime.localeCompare(b.startTime));
}
