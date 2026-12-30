import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const cookies = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
const readAccount = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ cookies: async () => cookies }));
vi.mock("./db", () => ({
  db: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: readAccount }) }) }),
  }),
}));
import { getSession, setSession } from "./auth";
import { AuthUnavailableError } from "./server/auth-lookup";

const originalAccount = {
  id: "member",
  name: "テスト会員",
  role: "member" as const,
  session_version: 1,
  created_at: "2026-11-25T00:00:00.123456+00:00",
};
const restoredAccount = { ...originalAccount, created_at: "2026-11-29T00:00:00.123456+00:00" };
const secret = "test-only-session-secret";

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-28T00:00:00Z"));
  vi.stubEnv("SESSION_SECRET", secret);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("Cookieがない場合は照会せず、照会先に会員がいない場合も未認証として扱う", async () => {
  await expect(getSession()).resolves.toBeNull();
  expect(readAccount).not.toHaveBeenCalled();

  await setSession(originalAccount);
  cookies.get.mockReturnValue({ value: cookies.set.mock.calls[0][1] });
  readAccount.mockResolvedValue({ data: null, error: null });
  await expect(getSession()).resolves.toBeNull();
});

it.each(["returned", "thrown"])("DB照会の障害を未認証と区別する (%s)", async (kind) => {
  await setSession(originalAccount);
  cookies.get.mockReturnValue({ value: cookies.set.mock.calls[0][1] });
  const privateError = new Error("private test data");
  if (kind === "returned") readAccount.mockResolvedValue({ data: null, error: privateError });
  else readAccount.mockRejectedValue(privateError);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  await expect(getSession()).rejects.toBeInstanceOf(AuthUnavailableError);
  expect(log.mock.calls).toEqual([["Authentication database lookup failed", { operation: "session" }]]);
});

it("復旧した会員は同じIDとバージョンでも退会前のセッションに戻らない", async () => {
  await setSession(originalAccount);
  cookies.get.mockReturnValue({ value: cookies.set.mock.calls[0][1] });
  readAccount.mockResolvedValue({ data: originalAccount });
  await expect(getSession()).resolves.toEqual(originalAccount);

  readAccount.mockResolvedValue({ data: restoredAccount });
  await expect(getSession()).resolves.toBeNull();
});

it("旧形式のセッションもアカウントの作成日時より古ければ拒否する", async () => {
  const { id, session_version } = originalAccount;
  const payload = Buffer.from(JSON.stringify({
    id, session_version, exp: Date.now() + 30 * 86400 * 1000,
  })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  cookies.get.mockReturnValue({ value: `${payload}.${signature}` });
  readAccount.mockResolvedValue({ data: originalAccount });
  await expect(getSession()).resolves.toEqual(originalAccount);

  readAccount.mockResolvedValue({ data: restoredAccount });
  await expect(getSession()).resolves.toBeNull();
});
