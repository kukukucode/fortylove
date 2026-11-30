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
  vi.unstubAllEnvs();
  vi.useRealTimers();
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
