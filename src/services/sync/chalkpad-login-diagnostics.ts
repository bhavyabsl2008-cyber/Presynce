export type LoginFailureStage =
  | "http-rejection"
  | "unreadable-json"
  | "unexpected-app-status"
  | "missing-user-data";

export type LoginRedirectCategory = "yes" | "no";

export type LoginDestinationCategory =
  | "expected"
  | "same-host-other-path"
  | "different-origin"
  | "unavailable";

export type LoginContentTypeCategory =
  | "json"
  | "html"
  | "text"
  | "xml"
  | "missing"
  | "other";

export interface LoginFailureDiagnostic {
  stage: LoginFailureStage;
  httpStatus: number | "unknown";
  redirected: LoginRedirectCategory;
  destination: LoginDestinationCategory;
  contentType: LoginContentTypeCategory;
  appStatus?: string;
}

export interface LoginResponseMetadata {
  status?: number;
  redirected?: boolean;
  url?: string;
  headers?: {
    get?: (name: string) => string | null;
  } | null;
}

export function classifyHttpStatus(status: unknown): number | "unknown" {
  return typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599
    ? status
    : "unknown";
}

export function classifyRedirected(redirected: unknown): LoginRedirectCategory {
  return redirected === true ? "yes" : "no";
}

export function classifyDestination(
  responseUrl: unknown,
  expectedUrl: string
): LoginDestinationCategory {
  if (typeof responseUrl !== "string" || responseUrl.trim() === "") {
    return "unavailable";
  }

  try {
    const actual = new URL(responseUrl);
    const expected = new URL(expectedUrl);

    if (actual.origin !== expected.origin) {
      return "different-origin";
    }
    if (
      actual.pathname === expected.pathname &&
      actual.search === expected.search &&
      actual.hash === expected.hash
    ) {
      return "expected";
    }
    return "same-host-other-path";
  } catch {
    return "unavailable";
  }
}

export function classifyContentType(
  rawHeader: string | null | undefined
): LoginContentTypeCategory {
  if (typeof rawHeader !== "string" || rawHeader.trim() === "") {
    return "missing";
  }

  const mediaType = rawHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!mediaType) {
    return "missing";
  }
  if (
    mediaType === "application/json" ||
    mediaType === "text/json" ||
    mediaType.endsWith("+json")
  ) {
    return "json";
  }
  if (mediaType === "text/html" || mediaType === "application/xhtml+xml") {
    return "html";
  }
  if (mediaType === "text/plain") {
    return "text";
  }
  if (
    mediaType === "application/xml" ||
    mediaType === "text/xml" ||
    mediaType.endsWith("+xml")
  ) {
    return "xml";
  }
  return "other";
}

export function classifyAppStatus(rawStatus: unknown): string {
  const status = String(rawStatus ?? "");
  return /^\d{1,3}$/.test(status) ? status : "unknown";
}

export function buildLoginFailureDiagnostic(
  stage: LoginFailureStage,
  res: LoginResponseMetadata,
  expectedUrl: string,
  rawAppStatus?: unknown
): LoginFailureDiagnostic {
  const diagnostic: LoginFailureDiagnostic = {
    stage,
    httpStatus: classifyHttpStatus(res.status),
    redirected: classifyRedirected(res.redirected),
    destination: classifyDestination(res.url, expectedUrl),
    contentType: classifyContentType(res.headers?.get?.("content-type")),
  };

  if (stage === "unexpected-app-status") {
    diagnostic.appStatus = classifyAppStatus(rawAppStatus);
  }

  return diagnostic;
}

export function logLoginFailure(
  stage: LoginFailureStage,
  res: LoginResponseMetadata,
  expectedUrl: string,
  rawAppStatus?: unknown
): LoginFailureDiagnostic {
  const diagnostic = buildLoginFailureDiagnostic(stage, res, expectedUrl, rawAppStatus);
  console.warn("[Chalkpad login]", JSON.stringify(diagnostic));
  return diagnostic;
}
