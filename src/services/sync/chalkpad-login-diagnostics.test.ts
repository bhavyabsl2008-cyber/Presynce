import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { ChalkpadMobileService } from "./chalkpad-mobile";
import { ChalkpadLoginError } from "./chalkpad-errors";
import {
  classifyAppStatus,
  classifyContentType,
  classifyDestination,
  classifyHttpStatus,
  classifyRedirected,
  type LoginFailureDiagnostic,
} from "./chalkpad-login-diagnostics";
import { POST } from "@/app/api/chalkpad/sync/route";

const EXPECTED_LOGIN_URL = "https://cuiet.codebrigade.in/mobilev2/appLoginAuthV2";

const VALID_STAGES = new Set([
  "http-rejection",
  "unreadable-json",
  "unexpected-app-status",
  "missing-user-data",
]);
const VALID_REDIRECTED = new Set(["yes", "no"]);
const VALID_DESTINATIONS = new Set([
  "expected",
  "same-host-other-path",
  "different-origin",
  "unavailable",
]);
const VALID_CONTENT_TYPES = new Set([
  "json",
  "html",
  "text",
  "xml",
  "missing",
  "other",
]);

function makeMockResponse(options: {
  status: number;
  body?: string | null;
  headers?: Record<string, string>;
  url?: string;
  redirected?: boolean;
}): Response {
  const res = new Response(options.body ?? null, {
    status: options.status,
    headers: options.headers,
  });

  if (options.url !== undefined) {
    Object.defineProperty(res, "url", { value: options.url, configurable: true });
  }
  if (options.redirected !== undefined) {
    Object.defineProperty(res, "redirected", {
      value: options.redirected,
      configurable: true,
    });
  }
  return res;
}

function parseLoggedDiagnostic(warnSpy: ReturnType<typeof vi.spyOn>): LoginFailureDiagnostic {
  expect(warnSpy).toHaveBeenCalledTimes(1);
  expect(warnSpy.mock.calls[0][0]).toBe("[Chalkpad login]");
  const serialized = warnSpy.mock.calls[0][1];
  expect(typeof serialized).toBe("string");
  const parsed = JSON.parse(serialized as string) as LoginFailureDiagnostic;

  expect(VALID_STAGES.has(parsed.stage)).toBe(true);
  expect(
    parsed.httpStatus === "unknown" ||
      (typeof parsed.httpStatus === "number" && parsed.httpStatus >= 100 && parsed.httpStatus <= 599)
  ).toBe(true);
  expect(VALID_REDIRECTED.has(parsed.redirected)).toBe(true);
  expect(VALID_DESTINATIONS.has(parsed.destination)).toBe(true);
  expect(VALID_CONTENT_TYPES.has(parsed.contentType)).toBe(true);

  return parsed;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("failed-login fixed-category classifiers", () => {
  it("classifies HTTP status codes within 100-599 and bounds invalid values", () => {
    expect(classifyHttpStatus(403)).toBe(403);
    expect(classifyHttpStatus(200)).toBe(200);
    expect(classifyHttpStatus(599)).toBe(599);
    expect(classifyHttpStatus(0)).toBe("unknown");
    expect(classifyHttpStatus(999)).toBe("unknown");
    expect(classifyHttpStatus(Number.NaN)).toBe("unknown");
    expect(classifyHttpStatus("403")).toBe("unknown");
  });

  it("classifies redirect booleans strictly into yes/no", () => {
    expect(classifyRedirected(true)).toBe("yes");
    expect(classifyRedirected(false)).toBe("no");
    expect(classifyRedirected(undefined)).toBe("no");
  });

  it("classifies final destination against expected endpoint without returning raw URLs", () => {
    expect(classifyDestination(EXPECTED_LOGIN_URL, EXPECTED_LOGIN_URL)).toBe("expected");
    expect(
      classifyDestination(`${EXPECTED_LOGIN_URL}?session=SECRET_QS`, EXPECTED_LOGIN_URL)
    ).toBe("same-host-other-path");
    expect(
      classifyDestination("https://cuiet.codebrigade.in/login", EXPECTED_LOGIN_URL)
    ).toBe("same-host-other-path");
    expect(
      classifyDestination("https://waf.example.com/challenge?id=SECRET", EXPECTED_LOGIN_URL)
    ).toBe("different-origin");
    expect(
      classifyDestination("http://cuiet.codebrigade.in/mobilev2/appLoginAuthV2", EXPECTED_LOGIN_URL)
    ).toBe("different-origin");
    expect(classifyDestination("", EXPECTED_LOGIN_URL)).toBe("unavailable");
    expect(classifyDestination("not-a-valid-url", EXPECTED_LOGIN_URL)).toBe("unavailable");
  });

  it("classifies content types into fixed categories and drops parameters", () => {
    expect(classifyContentType("application/json; charset=utf-8")).toBe("json");
    expect(classifyContentType("application/problem+json; token=SECRET")).toBe("json");
    expect(classifyContentType("TEXT/HTML; charset=UTF-8")).toBe("html");
    expect(classifyContentType("application/xhtml+xml")).toBe("html");
    expect(classifyContentType("text/plain; charset=utf-8")).toBe("text");
    expect(classifyContentType("application/xml")).toBe("xml");
    expect(classifyContentType("text/xml")).toBe("xml");
    expect(classifyContentType("application/atom+xml")).toBe("xml");
    expect(classifyContentType(null)).toBe("missing");
    expect(classifyContentType("")).toBe("missing");
    expect(classifyContentType("   ")).toBe("missing");
    expect(classifyContentType("application/octet-stream; secret=VAL")).toBe("other");
  });

  it("bounds application status to 1-3 digits or unknown", () => {
    expect(classifyAppStatus("0")).toBe("0");
    expect(classifyAppStatus(403)).toBe("403");
    expect(classifyAppStatus("invalid_secret_status")).toBe("unknown");
    expect(classifyAppStatus(undefined)).toBe("unknown");
  });
});

describe("ChalkpadMobileService.initiateLogin failure diagnostics", () => {
  it("records HTTP 403 at expected endpoint with HTML content type and no redirect", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        makeMockResponse({
          status: 403,
          body: "<html><title>Access Denied</title></html>",
          headers: { "content-type": "text/html; charset=UTF-8" },
          url: EXPECTED_LOGIN_URL,
          redirected: false,
        })
      )
    );

    const err = await ChalkpadMobileService.initiateLogin("student", "example").catch((e) => e);
    expect(err).toBeInstanceOf(ChalkpadLoginError);
    expect((err as ChalkpadLoginError).reason).toBe("unavailable");

    expect(parseLoggedDiagnostic(warnSpy)).toEqual({
      stage: "http-rejection",
      httpStatus: 403,
      redirected: "no",
      destination: "expected",
      contentType: "html",
    });
  });

  it("records redirected same-host failure destination and content type", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        makeMockResponse({
          status: 403,
          body: "Forbidden",
          headers: { "content-type": "text/plain; charset=utf-8" },
          url: "https://cuiet.codebrigade.in/login?next=/mobilev2/appLoginAuthV2",
          redirected: true,
        })
      )
    );

    const err = await ChalkpadMobileService.initiateLogin("student", "example").catch((e) => e);
    expect(err).toBeInstanceOf(ChalkpadLoginError);

    expect(parseLoggedDiagnostic(warnSpy)).toEqual({
      stage: "http-rejection",
      httpStatus: 403,
      redirected: "yes",
      destination: "same-host-other-path",
      contentType: "text",
    });
  });

  it("records redirected different-origin unreadable HTML returned with HTTP 200", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        makeMockResponse({
          status: 200,
          body: "<html><body>WAF Challenge</body></html>",
          headers: { "content-type": "text/html; charset=utf-8" },
          url: "https://challenge.cdn.example/verify?ray=SECRET_RAY",
          redirected: true,
        })
      )
    );

    const err = await ChalkpadMobileService.initiateLogin("student", "example").catch((e) => e);
    expect(err).toBeInstanceOf(ChalkpadLoginError);
    expect((err as ChalkpadLoginError).reason).toBe("unexpected");

    expect(parseLoggedDiagnostic(warnSpy)).toEqual({
      stage: "unreadable-json",
      httpStatus: 200,
      redirected: "yes",
      destination: "different-origin",
      contentType: "html",
    });
  });

  it("records unexpected application status and missing user data with fixed categories", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        makeMockResponse({
          status: 200,
          body: JSON.stringify({ status: "0", message: "Wrong password" }),
          headers: { "content-type": "application/json; charset=utf-8" },
          url: EXPECTED_LOGIN_URL,
          redirected: false,
        })
      )
    );

    await ChalkpadMobileService.initiateLogin("student", "example").catch(() => {});
    expect(parseLoggedDiagnostic(warnSpy)).toEqual({
      stage: "unexpected-app-status",
      httpStatus: 200,
      redirected: "no",
      destination: "expected",
      contentType: "json",
      appStatus: "0",
    });

    warnSpy.mockClear();
    const missingUserRes = makeMockResponse({
      status: 200,
      body: JSON.stringify({ status: "4", data: [] }),
      url: "",
      redirected: false,
    });
    missingUserRes.headers.delete("content-type");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(missingUserRes));

    await ChalkpadMobileService.initiateLogin("student", "example").catch(() => {});
    expect(parseLoggedDiagnostic(warnSpy)).toEqual({
      stage: "missing-user-data",
      httpStatus: 200,
      redirected: "no",
      destination: "unavailable",
      contentType: "missing",
    });
  });

  it("never logs credentials, cookies, tokens, raw URLs, or response bodies across all failure paths", async () => {
    const secrets = {
      username: "SENTINEL_ROLL_2410990001",
      password: "SENTINEL_PASS_!#98765",
      cookieA: "SENTINEL_CI_SESSION_9911",
      cookieB: "SENTINEL_PHPSESSID_2244",
      tokenA: "SENTINEL_SECURITY_TOKEN_XYZ",
      tokenB: "SENTINEL_URL_TOKEN_ABC",
      rawHost: "blocked-waf.example.invalid",
      rawPath: "secret-block-path",
      bodyHtml: "SENTINEL_HTML_BODY_PAYLOAD",
      bodyJson: "SENTINEL_JSON_BODY_PAYLOAD",
      appStatusSecret: "SENTINEL_RAW_APP_STATUS",
      ctParamSecret: "SENTINEL_CT_PARAM_SECRET",
    };

    const forbiddenSubstrings = [
      secrets.username,
      secrets.password,
      secrets.cookieA,
      secrets.cookieB,
      "ci_session",
      "PHPSESSID",
      secrets.tokenA,
      secrets.tokenB,
      secrets.rawHost,
      secrets.rawPath,
      "cuiet.codebrigade.in",
      "appLoginAuthV2",
      "https://",
      secrets.bodyHtml,
      secrets.bodyJson,
      secrets.appStatusSecret,
      secrets.ctParamSecret,
    ];

    const scenarios: Response[] = [
      // 1. HTTP 403 rejection redirected to external WAF with cookies, tokens, raw URL, and HTML body
      makeMockResponse({
        status: 403,
        body: `<html><body>${secrets.bodyHtml} token=${secrets.tokenA}</body></html>`,
        headers: {
          "content-type": `text/html; boundary=${secrets.ctParamSecret}`,
          "set-cookie": `ci_session=${secrets.cookieA}; Path=/`,
          "x-auth-token": secrets.tokenA,
        },
        url: `https://${secrets.rawHost}/${secrets.rawPath}?token=${secrets.tokenB}`,
        redirected: true,
      }),
      // 2. HTTP 200 unreadable body at expected endpoint
      makeMockResponse({
        status: 200,
        body: `<html>${secrets.bodyHtml} ${secrets.username}</html>`,
        headers: {
          "content-type": `text/html; param=${secrets.ctParamSecret}`,
          "set-cookie": `PHPSESSID=${secrets.cookieB}; HttpOnly`,
        },
        url: `${EXPECTED_LOGIN_URL}?token=${secrets.tokenB}`,
        redirected: false,
      }),
      // 3. HTTP 200 unexpected non-numeric app status with secret body fields
      makeMockResponse({
        status: 200,
        body: JSON.stringify({
          status: secrets.appStatusSecret,
          message: secrets.bodyJson,
          token: secrets.tokenA,
        }),
        headers: {
          "content-type": `application/json; param=${secrets.ctParamSecret}`,
          "set-cookie": `ci_session=${secrets.cookieA}`,
        },
        url: EXPECTED_LOGIN_URL,
        redirected: false,
      }),
      // 4. HTTP 200 missing user data with secret fields
      makeMockResponse({
        status: 200,
        body: JSON.stringify({
          status: "4",
          data: [{ name: secrets.bodyJson, token: secrets.tokenA }],
        }),
        headers: {
          "content-type": `application/x-custom-${secrets.ctParamSecret}`,
          "set-cookie": `ci_session=${secrets.cookieA}`,
        },
        url: EXPECTED_LOGIN_URL,
        redirected: false,
      }),
    ];

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    for (const mockResponse of scenarios) {
      warnSpy.mockClear();
      errorSpy.mockClear();
      infoSpy.mockClear();
      logSpy.mockClear();

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse));

      const req = new NextRequest("http://localhost:3000/api/chalkpad/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: secrets.username,
          password: secrets.password,
        }),
      });

      const routeRes = await POST(req);
      const routeBody = await routeRes.text();

      expect(routeRes.status).toBe(502);
      parseLoggedDiagnostic(warnSpy);

      const allEmittedText = [
        ...warnSpy.mock.calls.flat(),
        ...errorSpy.mock.calls.flat(),
        ...infoSpy.mock.calls.flat(),
        ...logSpy.mock.calls.flat(),
        routeBody,
      ]
        .map((part) => (typeof part === "string" ? part : JSON.stringify(part)))
        .join("\n");

      for (const forbidden of forbiddenSubstrings) {
        expect(allEmittedText).not.toContain(forbidden);
      }
    }
  });
});
