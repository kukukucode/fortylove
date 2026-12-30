import { beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  readUser: vi.fn(),
  maybeSingle: vi.fn(),
  rpc: vi.fn(),
  embed: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getSession: mocks.session }));
vi.mock("@/lib/db", () => ({
  db: () => ({
    from: (table: string) => ({ select: () => ({ eq: () => ({
      maybeSingle: table === "users" ? mocks.readUser : mocks.maybeSingle,
    }) }) }),
    rpc: mocks.rpc,
  }),
}));
vi.mock("@/lib/embeddings", () => ({
  embedTexts: mocks.embed,
  EMBEDDING_MODEL: "gemini-embedding-001",
}));
import { POST } from "./route";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ id: "owner" });
  mocks.readUser.mockResolvedValue({ data: { role: "super_admin" } });
  mocks.maybeSingle.mockResolvedValue({ data: null });
  mocks.rpc.mockResolvedValue({ data: 1, error: null });
  mocks.embed.mockImplementation(async (texts: string[]) => texts.map(() => Array(768).fill(0.1)));
});
async function request(
  files: File[],
  origin = "http://localhost",
  replacement?: { documentId: string; expectedVersion: number },
) {
  const body = new FormData();
  files.forEach((file) => body.append("files", file));
  if (replacement) body.append("replace", "1");
  body.append(
    "reviews",
    JSON.stringify(
      await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          hash: createHash("sha256")
            .update(await file.text())
            .digest("hex"),
          expectedVersion: 0,
          ...replacement,
        })),
      ),
    ),
  );
  return new Request("http://localhost/api/admin/chatbot/import", {
    method: "POST",
    headers: { origin },
    body,
  });
}
const file = (name = "a.md", count = 1) =>
  new File([Array.from({ length: count }, (_, i) => `## 質問${i}\n回答です。`).join("\n")], name);
it("未認証・admin・別originでは取り込まない", async () => {
  mocks.session.mockResolvedValue(null);
  expect((await POST(await request([file()]))).status).toBe(403);
  mocks.session.mockResolvedValue({ id: "admin" });
  mocks.readUser.mockResolvedValue({ data: { role: "admin" } });
  expect((await POST(await request([file()]))).status).toBe(403);
  expect((await POST(await request([file()], "http://elsewhere"))).status).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("ファイル数と合計容量をサーバーでも拒否する", async () => {
  expect(
    (await POST(await request(Array.from({ length: 11 }, (_, i) => file(`${i}.md`))))).status,
  ).toBe(400);
  expect((await POST(await request([new File(["a".repeat(1000001)], "a.md")]))).status).toBe(400);
  expect(mocks.embed).not.toHaveBeenCalled();
});
it("1001件のファイルを中止しても他のファイルは取り込む", async () => {
  const result = await (
    await POST(await request([file("over.md", 1001), file("valid.md")]))
  ).text();
  expect(result).toContain("1000件の上限を超えています");
  expect(result).toContain('"state":"完了"');
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  expect(mocks.rpc.mock.calls[0][1].p_name).toBe("valid.md");
});
it("Embeddingに失敗したら差し替えRPCを実行しない", async () => {
  mocks.embed.mockRejectedValue(new Error("APIの利用枠を超えました"));
  const text = await (await POST(await request([file()]))).text();
  expect(text).toContain('"state":"エラー"');
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("DB保存エラーを完了扱いにしない", async () => {
  mocks.rpc.mockResolvedValue({ error: { message: "test failure" } });
  const text = await (await POST(await request([file()]))).text();
  expect(text).toContain('"state":"エラー"');
  expect(text).not.toContain('"state":"完了"');
});

const originalId = "10000000-0000-4000-8000-000000000001";
const replacement = { documentId: originalId, expectedVersion: 3 };

it("更新は既存の保存名と確認済みの版で公開する", async () => {
  mocks.maybeSingle.mockResolvedValue({ data: { id: originalId, active_version: 3 } });
  const response = await POST(await request([file("existing.md")], undefined, replacement));
  expect(await response.text()).toContain('"state":"完了"');
  expect(mocks.rpc).toHaveBeenCalledWith("publish_chatbot_document", expect.objectContaining({
    p_name: "existing.md",
    p_expected_version: 3,
  }));
});

it.each([
  ["削除済み", null],
  ["更新済み", { id: originalId, active_version: 4 }],
  ["同名の別ファイル", { id: "10000000-0000-4000-8000-000000000002", active_version: 3 }],
] as const)("確認後に更新先が変わった場合は差し替えない（%s）", async (_description, data) => {
  mocks.maybeSingle.mockResolvedValue({ data });
  const response = await POST(await request([file("existing.md")], undefined, replacement));
  const result = await response.text();
  expect(result).toContain("更新先が変更されたため反映できませんでした");
  expect(result).toContain('"retryable":false');
  expect(mocks.rpc).not.toHaveBeenCalled();
});
