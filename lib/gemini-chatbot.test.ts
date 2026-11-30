import { describe, expect, it, vi } from "vitest";
import { buildGeneralSystemInstruction, generateGroundedAnswer } from "./gemini-chatbot";

const records = [{ id: "1", title: "初心者", content: "初心者も歓迎しています。", category: "参加条件", keywords: ["初心者"], priority: 0, is_active: true, source_name: "member.md" }];

describe("Gemini grounded chatbot", () => {
  it("一般回答も親しみのある文体で答え、サークル固有の情報は推測しない", () => {
    const prompt = buildGeneralSystemInstruction();
    expect(prompt).toContain("自然で親しみのある「です・ます」調");
    expect(prompt).toContain("全角の「！」を1〜2箇所");
    expect(prompt).toContain("完成した回答だけを返してください");
    expect(prompt).toContain("Fortyloveの会費・参加条件・日程・個人情報・運営判断は答えず");
  });

  it("質問と複数の資料をシステム指示から分け、必要な項目だけを送る", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
    const question = "初心者でもバイトと両立できますか？";
    await generateGroundedAnswer(question, [
      ...records,
      { ...records[0], id: "2", title: "参加頻度", content: "毎回の参加は必須ではありません。", keywords: ["参加頻度"] },
    ], { config: { apiKey: "test-api-key" }, fetcher });
    const body = String(fetcher.mock.calls[0][1]?.body);
    const payload = JSON.parse(body);
    const instruction = payload.systemInstruction.parts[0].text;
    expect(instruction).toContain("必ず __NO_ANSWER__ だけを返してください");
    expect(instruction).not.toContain(question);
    expect(instruction).not.toContain(records[0].content);
    expect(JSON.parse(payload.contents[0].parts[0].text)).toEqual({
      question,
      references: [
        { title: "初心者", content: "初心者も歓迎しています。", sourceKind: "markdown" },
        { title: "参加頻度", content: "毎回の参加は必須ではありません。", sourceKind: "markdown" },
      ],
    });
    expect(body).not.toContain("member.md");
    expect(body).not.toContain("test-api-key");
  });

  it("資料に答えがない応答は採用しない", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "__NO_ANSWER__" }] } }] }) });
    await expect(generateGroundedAnswer("質問", records, { config: { apiKey: "key" }, fetcher })).resolves.toBeNull();
  });

  it("根拠に基づく応答を返す", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "初心者も参加できます。" }] } }] }) });
    await expect(generateGroundedAnswer("質問", records, { config: { apiKey: "key" }, fetcher })).resolves.toBe("初心者も参加できます。");
  });

  it.each([
    ["初心者も参加できますよ！", "初心者も参加できます！"],
    ["集合は10時ですよ。", "集合は10時です。"],
    ["受付は現地ですよね？", "受付は現地ですか？"],
    ["アプリから予約してくださいね！\n気軽にご参加くださいね", "アプリから予約してください！\n気軽にご参加ください"],
    ["案内には「参加できますよ」とあります。", "案内には「参加できますよ」とあります。"],
    [
      "新歓は5月下旬までを予定しています！\nただし、募集人数に達した場合は期間内でも受付を終了することがあるので、気になっている方はぜひお早めにご参加くださいね、ではなく、お早めにご参加ください！",
      "新歓は5月下旬までを予定しています！\nただし、募集人数に達した場合は期間内でも受付を終了することがあるので、気になっている方はぜひお早めにご参加ください！",
    ],
    ["初心者も参加できますよ、じゃなく、初心者も参加できます！", "初心者も参加できます！"],
    ["期限は5月下旬ではなく、定員に達し次第締め切ります。", "期限は5月下旬ではなく、定員に達し次第締め切ります。"],
  ])("生成された回答の語尾と言い直しを整える %s", async (result, expected) => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [{ text: result }] } }],
    }));
    await expect(generateGroundedAnswer("参加方法を教えて", records, {
      config: { apiKey: "key" }, fetcher,
    })).resolves.toBe(expected);
  });

  it("APIの失敗を機密情報を含まない診断に変換する", async () => {
    const onFailure = vi.fn();
    const fetcher = vi.fn().mockResolvedValue(Response.json(
      { error: { message: "provider-response-body" } },
      { status: 429 },
    ));
    await expect(generateGroundedAnswer("質問", [], {
      config: { apiKey: "key" }, fetcher, general: true, onFailure,
    })).resolves.toBeNull();
    expect(onFailure).toHaveBeenCalledWith("Gemini APIの利用枠に達しました（HTTP 429）。");
  });

  it("モデルのパス表記を受け付け、回答文だけを取り出す", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [
        { thought: true, text: "内部の思考です。" },
        { text: "フェルトが空気抵抗や打球感に影響します。" },
      ] } }],
    }));
    await expect(generateGroundedAnswer("質問", [], {
      config: { apiKey: " key ", model: " models/gemini-3.5-flash-lite " },
      fetcher,
      general: true,
    })).resolves.toBe("フェルトが空気抵抗や打球感に影響します。");
    const [url, request] = fetcher.mock.calls[0];
    expect(url).toMatch(/\/gemini-3\.5-flash-lite:generateContent$/);
    expect(request.headers["x-goog-api-key"]).toBe("key");
    expect(JSON.parse(request.body).generationConfig).toEqual({ maxOutputTokens: 300 });
  });
});
