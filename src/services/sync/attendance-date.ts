const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function toIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeYear(rawYear: number): number {
  return rawYear < 100 ? 2000 + rawYear : rawYear;
}

/**
 * Parses a single date token in ISO (YYYY-MM-DD), Indian Chalkpad numeric
 * (DD-MM-YYYY / DD/MM/YYYY), or named-month (DD MMM YYYY, MMM DD, YYYY)
 * formats into a validated YYYY-MM-DD string.
 */
export function parseCalendarDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // Indian Chalkpad locale: DD-MM-YYYY, DD/MM/YYYY, DD-MM-YY, DD/MM/YY
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/);
  if (m) {
    return toIsoDate(normalizeYear(Number(m[3])), Number(m[2]), Number(m[1]));
  }

  // DD-MMM-YYYY or DD MMM YYYY or DD MMM, YYYY
  m = s.match(/^(\d{1,2})[-\s]+([A-Za-z]{3,9})[,\s-]+(\d{2}|\d{4})$/);
  if (m) {
    const month = MONTHS[m[2].toLowerCase()];
    if (!month) return null;
    return toIsoDate(normalizeYear(Number(m[3])), month, Number(m[1]));
  }

  // MMM DD, YYYY
  m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    if (!month) return null;
    return toIsoDate(Number(m[3]), month, Number(m[2]));
  }

  return null;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;?/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const DATE_TOKEN =
  "(?:\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}[-/]\\d{1,2}[-/](?:\\d{4}|\\d{2})|\\d{1,2}[-\\s]+[A-Za-z]{3,9}[,\\s-]+(?:\\d{4}|\\d{2})|[A-Za-z]{3,9}\\s+\\d{1,2},?\\s+\\d{4})";

// Strictly attendance-specific labels only. Generic "Date", "To Date", "to",
// "As on", and "Last Updated" are excluded so semester/footer/notice dates never match.
const ATTENDANCE_DATE_PATTERN = new RegExp(
  `(?:attendance\\s+(?:updated\\s+(?:through|upto|up\\s*to|till|on)|as\\s+on|marked\\s+(?:through|upto|up\\s*to|till|on)|upto|up\\s*to)|last\\s+attendance\\s+(?:marked|updated)?(?:\\s+on)?|lectures?\\s+marked\\s+(?:through|upto|up\\s*to|till|on))\\s*[:\\-]?\\s*(${DATE_TOKEN})`,
  "gi"
);

function maxAllowedIsoDate(referenceNow: Date): string {
  // Allow +1 UTC day so users in positive UTC offsets (e.g. IST +05:30) are never
  // false-rejected for today's date, while rejecting clearly future dates.
  const limit = new Date(referenceNow.getTime() + 24 * 60 * 60 * 1000);
  return limit.toISOString().split("T")[0];
}

/**
 * Extracts the latest actual attendance date present in Chalkpad HTML.
 * Returns null if no reliable, non-future attendance date is found.
 */
export function extractAttendanceUpdatedThrough(
  html: string,
  referenceNow: Date = new Date()
): string | null {
  if (!html || !html.trim()) return null;

  const text = stripHtmlToText(html);
  if (!text) return null;

  const maxIso = maxAllowedIsoDate(referenceNow);
  let latest: string | null = null;

  for (const match of text.matchAll(ATTENDANCE_DATE_PATTERN)) {
    const parsed = parseCalendarDate(match[1]);
    if (parsed && parsed <= maxIso && (!latest || parsed > latest)) {
      latest = parsed;
    }
  }

  return latest;
}

/**
 * Preserves the last known valid attendance date when a sync returns null/missing,
 * while allowing any valid newly extracted date to replace it.
 */
export function resolveNextAttendanceUpdatedThrough(
  previous: string | null | undefined,
  incoming: string | null | undefined
): string | null {
  if (typeof incoming === "string") {
    const parsedIncoming = parseCalendarDate(incoming);
    if (parsedIncoming) return parsedIncoming;
  }
  if (typeof previous === "string") {
    const parsedPrevious = parseCalendarDate(previous);
    if (parsedPrevious) return parsedPrevious;
  }
  return null;
}

/**
 * Formats an ISO YYYY-MM-DD attendance date in UTC so local browser timezones
 * never shift the calendar day, or returns an honest fallback when unavailable.
 */
export function formatAttendanceUpdatedThrough(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return "Attendance updated through — Date unavailable";
  }

  const parsed = parseCalendarDate(isoDate);
  if (!parsed) {
    return "Attendance updated through — Date unavailable";
  }

  const [y, m, d] = parsed.split("-").map(Number);
  const formatted = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));

  return `Attendance updated through ${formatted}`;
}

const SUBJECT_TO_DATE_PATTERN = new RegExp(
  `(?:\\bto\\b\\s*[:\\-]?\\s*(${DATE_TOKEN})|\\bfrom\\b\\s*[:\\-]?\\s*${DATE_TOKEN}\\s*(?:to|-|–|—)\\s*(${DATE_TOKEN}))`,
  "i"
);

/**
 * Extracts the individual subject's `To` date from a single Common Page 2
 * (`tt-box-new`) subject card's normalized text. Never scans outer page HTML.
 */
export function extractSubjectToDate(
  subjectBoxText: string,
  referenceNow: Date = new Date()
): string | null {
  if (!subjectBoxText || !subjectBoxText.trim()) return null;

  const match = subjectBoxText.match(SUBJECT_TO_DATE_PATTERN);
  const rawToken = match?.[1] ?? match?.[2];
  if (!rawToken) return null;

  const parsed = parseCalendarDate(rawToken);
  if (!parsed) return null;

  return parsed <= maxAllowedIsoDate(referenceNow) ? parsed : null;
}

/**
 * Formats a subject's Last Teaching Day in UTC (e.g. "Last teaching day: 16 Nov")
 * or returns "Last teaching day: Unavailable" when missing.
 */
export function formatSubjectLastTeachingDay(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return "Last teaching day: Unavailable";
  }

  const parsed = parseCalendarDate(isoDate);
  if (!parsed) {
    return "Last teaching day: Unavailable";
  }

  const [y, m, d] = parsed.split("-").map(Number);
  const formatted = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));

  return `Last teaching day: ${formatted}`;
}
