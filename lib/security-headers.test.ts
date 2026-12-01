import { expect, it } from "vitest";
import { securityHeaders, securityHeadersForBuild } from "./security-headers";

it("ローカル既定値とVercelの非本番環境では既存ヘッダーを使う", () => {
  expect(securityHeadersForBuild({})).toEqual(securityHeaders);
  for (const VERCEL_ENV of ["preview", "development"]) {
    expect(securityHeadersForBuild({ FORTYLOVE_CSP_REPORT_ONLY: "1", VERCEL_ENV })).toEqual(securityHeaders);
  }
  expect(securityHeadersForBuild({ FORTYLOVE_CSP_REPORT_ONLY: "1", VERCEL: "1" })).toEqual(securityHeaders);
});

it("Vercel本番では既存の強制ポリシーにReport-Onlyを追加する", () => {
  const headers = securityHeadersForBuild({ VERCEL: "1", VERCEL_ENV: "production" });
  expect(headers.slice(0, -1)).toEqual(securityHeaders);
  expect(headers.at(-1)?.key).toBe("Content-Security-Policy-Report-Only");
});

it("ローカルの検証では追加ヘッダーに許可する接続先のオリジンだけを含める", () => {
  const headers = securityHeadersForBuild({
    FORTYLOVE_CSP_REPORT_ONLY: "1",
    NEXT_PUBLIC_SUPABASE_URL: "https://fixture.supabase.test/storage/",
    NEXT_PUBLIC_SENTRY_DSN: "https://test-key@ingest.sentry.test/1",
  });
  expect(headers.slice(0, -1)).toEqual(securityHeaders);
  expect(headers.at(-1)).toMatchObject({
    key: "Content-Security-Policy-Report-Only",
    value: expect.stringContaining("connect-src 'self' https://fixture.supabase.test https://ingest.sentry.test"),
  });
  expect(headers.at(-1)?.value).not.toMatch(/test-key|\/storage\/|report-uri|report-to/);
});
