import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc, from }) }));

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-25T00:00:00Z"));
  rpc.mockReset();
  from.mockReset();
});

afterEach(() => vi.useRealTimers());

it("新RPCの適用待ちでも最長1分だけ同じ参照元の従来検索を使う", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } })
    .mockResolvedValue({ data: [], error: null });
  const { readKnowledge } = await import("./knowledge-data");

  await readKnowledge(["member.md"], "入会費");
  await readKnowledge(["member.md"], "練習頻度");
  expect(rpc.mock.calls.map(([procedure]) => procedure)).toEqual([
    "search_chatbot_candidates", "search_chatbot_knowledge", "search_chatbot_knowledge",
  ]);
  expect(rpc.mock.calls[1][1]).toEqual(rpc.mock.calls[0][1]);

  vi.advanceTimersByTime(60_000);
  await readKnowledge(["member.md"], "練習頻度");
  expect(rpc).toHaveBeenLastCalledWith("search_chatbot_candidates", expect.objectContaining({
    p_sources: ["member.md"],
  }));
});

it("設定不足以外の検索エラーでは検索方式を切り替えない", async () => {
  rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
  const { readKnowledge } = await import("./knowledge-data");
  await expect(readKnowledge(["member.md"], "入会費")).rejects.toThrow("回答資料を取得できませんでした。");
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("検索結果でもロールに許可された有効な資料とFAQに限定する", async () => {
  rpc.mockResolvedValue({
    data: [
      { id: "member", source_kind: "markdown", source_name: "member.md", is_active: true },
      { id: "admin", source_kind: "markdown", source_name: "private.md", is_active: true },
      { id: "archived", source_kind: "markdown", source_name: "member.md", is_active: false },
      { id: "faq", source_kind: "faq", source_name: null, is_active: true },
    ],
    error: null,
  });
  const { readKnowledge } = await import("./knowledge-data");
  expect((await readKnowledge(["member.md"], "入会費")).map(({ id }) => id)).toEqual(["member", "faq"]);
});

it("会場設備も対象ロールで公開されたMarkdownに限定する", async () => {
  const record = { category: "会場設備", is_active: true, source_name: "member.md" };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({
      data: [
        { ...record, id: "venue" },
        { ...record, id: "private", source_name: "admin.md" },
        { ...record, id: "archived", is_active: false },
        { ...record, id: "other-topic", category: "案内" },
      ],
      error: null,
    }),
  };
  from.mockReturnValue(query);
  const { readVenueEquipment } = await import("./knowledge-data");
  expect(await readVenueEquipment([])).toEqual([]);
  expect(from).not.toHaveBeenCalled();
  expect((await readVenueEquipment(["member.md"])).map(({ id }) => id)).toEqual(["venue"]);
  expect(from).toHaveBeenCalledWith("chatbot_knowledge");
  expect(query.eq.mock.calls).toEqual([["category", "会場設備"], ["source_type", "markdown"], ["is_active", true]]);
  expect(query.in).toHaveBeenCalledWith("source_name", ["member.md"]);
});
