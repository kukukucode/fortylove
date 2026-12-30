import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  db: vi.fn(),
  read: vi.fn(),
  embed: vi.fn(),
  generate: vi.fn(),
  events: vi.fn(),
  venues: vi.fn(),
  rpc: vi.fn(),
  email: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getSession: mocks.session }));
vi.mock("@/lib/db", () => ({ db: mocks.db }));
vi.mock("@/lib/server/knowledge-data", () => ({ readKnowledge: mocks.read, readVenueEquipment: mocks.venues }));
vi.mock("@/lib/chatbot-escalation-email", () => ({ sendChatbotEscalationEmail: mocks.email }));
vi.mock("@/lib/embeddings", () => ({ embedTexts: mocks.embed }));
vi.mock("@/lib/gemini-chatbot", () => ({ generateGroundedAnswer: mocks.generate }));
vi.mock("@/lib/server/chatbot-events", () => ({ answerEvents: mocks.events }));
import { POST } from "./route";
import { POST as escalate } from "./escalate/route";
import { issueGeneralTicket } from "@/lib/server/general-answer-ticket";
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SESSION_SECRET", "test-only-secret");
  mocks.session.mockResolvedValue({ id: "member-1", role: "member" });
  mocks.db.mockReturnValue({
    rpc: mocks.rpc,
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data:
              table === "users"
                ? { role: "member" }
                : table === "app_settings"
                ? {
                    chatbot_member_enabled: true,
                    chatbot_member_sources: ["member.md"],
                    chatbot_admin_sources: ["private.md"],
                  }
                : null,
          }),
        }),
      }),
    }),
  });
  mocks.rpc.mockResolvedValue({ data: true });
  mocks.read.mockResolvedValue([]);
  mocks.venues.mockResolvedValue([]);
  mocks.embed.mockRejectedValue(new Error("Offline"));
  mocks.generate.mockReset().mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());
const request = (body: object, origin = "http://localhost") =>
  new Request("http://localhost/api/chatbot/preview", {
    method: "POST",
    headers: { origin },
    body: JSON.stringify(body),
  });
it("別オリジンから届いたリクエストでは利用枠を消費しない", async () => {
  expect((await POST(request({ message: "入会費は？" }, "http://other.test"))).status).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
const combinedQuestion = "入会金はいくら？練習頻度は？";
const candidateBase = {
  category: "案内",
  priority: 0,
  is_active: true,
  lexical_score: 0.6,
};
const combinedQuestionCandidates = [
  { ...candidateBase, id: "fee", title: "入会金", content: "5000円です。", keywords: ["入会金"] },
  {
    ...candidateBase,
    id: "practice",
    title: "練習頻度",
    content: "週に2回です。",
    keywords: ["練習頻度"],
  },
];

it("スコアが近い異なる資料をGeminiでまとめて返す", async () => {
  const answer = "入会金は5000円で、体験練習は週に2回です。";
  mocks.read.mockResolvedValue(combinedQuestionCandidates);
  mocks.generate.mockResolvedValue(answer);
  const result = await POST(request({ message: combinedQuestion }));
  expect(mocks.generate).toHaveBeenCalledTimes(1);
  expect(mocks.generate).toHaveBeenCalledWith(combinedQuestion, combinedQuestionCandidates, {
    audience: "member",
  });
  const data = await result.json();
  expect(data).toMatchObject({ kind: "gemini", answer: "入会金は5000円で、新歓練習は週に2回です。" });
  expect(data.choices).toBeUndefined();
});
it("体験練習で検索しても基本回答は新歓練習と表記する", async () => {
  mocks.read.mockResolvedValue([{
    ...candidateBase, id: "practice", title: "体験練習",
    content: "体験練習の予約はアプリから。新歓の体験練習は無料です。", keywords: ["体験練習"],
  }]);
  const result = await POST(request({ message: "体験練習" }));
  expect(mocks.read).toHaveBeenCalledWith(["member.md"], "体験練習", undefined, undefined);
  expect(await result.json()).toMatchObject({
    kind: "knowledge", answer: "新歓練習の予約はアプリから。新歓練習は無料です。",
  });
});
it("Geminiの回答を採用できなければ選択肢を返す", async () => {
  mocks.read.mockResolvedValue(combinedQuestionCandidates);
  const result = await POST(request({ message: combinedQuestion }));
  expect(mocks.generate).toHaveBeenCalledTimes(1);
  expect(await result.json()).toMatchObject({
    kind: "choices",
    choices: [
      { id: "fee", title: "入会金" },
      { id: "practice", title: "練習頻度" },
    ],
  });
});
it("全体上限に達してもGeminiを呼ばずに候補を返す", async () => {
  mocks.rpc.mockImplementation(async (procedure) => ({
    data: procedure !== "consume_request_rate_limit",
  }));
  mocks.read.mockResolvedValue(combinedQuestionCandidates);

  const result = await POST(request({ message: combinedQuestion }));
  expect(await result.json()).toMatchObject({
    kind: "choices",
    choices: [{ id: "fee" }, { id: "practice" }],
  });
  expect(mocks.embed).not.toHaveBeenCalled();
  expect(mocks.generate).not.toHaveBeenCalled();
});
it("独立した字句候補と意味候補を両方とも回答の根拠に使う", async () => {
  const vector = Array<number>(768).fill(0.1);
  mocks.embed.mockResolvedValue([vector]);
  mocks.read
    .mockResolvedValueOnce([combinedQuestionCandidates[0]])
    .mockResolvedValueOnce([{ ...combinedQuestionCandidates[1], lexical_score: 0, semantic_score: 0.91 }]);
  mocks.generate.mockResolvedValue("入会金と練習頻度のご案内です。");

  expect(await (await POST(request({ message: combinedQuestion }))).json()).toMatchObject({
    kind: "gemini",
  });
  expect(mocks.read).toHaveBeenCalledTimes(2);
  expect(mocks.read).toHaveBeenLastCalledWith(["member.md"], expect.any(String), vector);
  expect(mocks.generate.mock.calls[0][1].map((candidate: { id: string }) => candidate.id)).toEqual([
    "fee", "practice",
  ]);
});
it("入会金は入会費として検索し、一意の項目の本文を返す", async () => {
  mocks.read.mockResolvedValue([
    { ...candidateBase, id: "fee", title: "入会費はいくらですか？", content: "5000円です。", keywords: ["入会費"] },
    { ...candidateBase, id: "camp-fee", title: "合宿費はいくらですか？", content: "8000円です。", keywords: ["いくら"] },
  ]);
  const result = await POST(request({ message: "入会金はいくら？" }));
  expect(mocks.read).toHaveBeenCalledWith(["member.md"], "入会費はいくら?", undefined, undefined);
  expect(await result.json()).toMatchObject({ kind: "knowledge", answer: "5000円です。" });
  expect(mocks.embed).not.toHaveBeenCalled();
  expect(mocks.generate).not.toHaveBeenCalled();
});
it("参加費の質問で参加だけが一致した項目は選択肢に含めない", async () => {
  mocks.read.mockResolvedValue([
    { ...candidateBase, id: "required", title: "毎回参加は必須ですか？", content: "任意です。", keywords: ["参加"] },
    { ...candidateBase, id: "entry", title: "大会の参加費", content: "参加費は別途かかります。", keywords: ["大会", "参加費"] },
  ]);
  const result = await POST(request({ message: "参加費の内訳を知りたい" }));
  const data = await result.json();
  expect(data.kind).toBe("choices");
  expect(data.choices).toEqual([{ id: "entry", label: "1", title: "大会の参加費" }]);
});
it("雨天の質問で練習だけが一致した候補は表示しない", async () => {
  mocks.read.mockResolvedValue([
    { ...candidateBase, id: "frequency", title: "練習頻度", content: "週に2回です。", keywords: ["練習"] },
    { ...candidateBase, id: "practice", title: "初心者の練習", content: "初心者も歓迎です。", keywords: ["練習"] },
  ]);
  const result = await POST(request({ message: "練習は雨でもやる？" }));
  const data = await result.json();
  expect(data.kind).toBe("fallback");
  expect(data.choices).toBeUndefined();
});
it("資料なしでは回答生成を呼ばず一般回答ボタンを提案", async () => {
  const result = await POST(request({ message: "ラケットの選び方" }));
  expect((await result.json()).generalTicket).toBeTruthy();
  expect(mocks.generate).not.toHaveBeenCalled();
});
it("ボールの表面の質問は資料で答えられなくても一般回答に進める", async () => {
  const message = "ボールの表面けば立つのってなんで";
  const records = [{
    ...candidateBase,
    id: "ball-fee",
    title: "練習のボール代",
    content: "ボール代は会費に含まれています。",
    keywords: ["ボール"],
  }];
  mocks.read.mockResolvedValue(records);
  mocks.generate
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce("表面のフェルトは、ボールの速さや跳ね方などに影響します。");

  const fallback = await (await POST(request({ message }))).json();
  expect(fallback).toMatchObject({ kind: "fallback", generalTicket: expect.any(String) });
  expect(mocks.generate).toHaveBeenCalledTimes(1);
  expect(mocks.generate).toHaveBeenCalledWith(message, records, { audience: "member" });
  const general = await (await POST(request({ message, generalTicket: fallback.generalTicket }))).json();
  expect(general).toMatchObject({
    kind: "general",
    answer: expect.stringContaining("公式回答ではありません"),
  });
  expect(general.answer).toContain("フェルト");
  expect(mocks.generate).toHaveBeenLastCalledWith(message, [], { general: true, audience: "member" });
});

it("クラブ固有の質問へつながる場合は資料から回答できなくても一般回答に進めない", async () => {
  const message = "ちなみに、ボールの表面の素材は？";
  mocks.read.mockResolvedValue([{
    ...candidateBase,
    id: "equipment",
    title: "練習用具の案内",
    content: "練習用具は事前の案内をご確認ください。",
    keywords: ["ボール"],
  }]);
  const result = await POST(request({ message, history: ["Fortyloveで使う練習用具を教えて"] }));
  const data = await result.json();
  expect(data.kind).toBe("fallback");
  expect(data.generalTicket).toBeUndefined();
});
it("固有情報に一般回答を提案せず有人対応を案内", async () => {
  const data = await (await POST(request({ message: "会費はいくらですか" }))).json();
  expect(data.generalTicket).toBeUndefined();
  expect(data.offerEscalation).toBe(true);
});
it("memberがadmin対象を指定してもmember資料しか検索しない", async () => {
  await POST(request({ message: "質問です", audience: "admin" }));
  expect(mocks.read).toHaveBeenCalledWith(["member.md"], "質問です", undefined, undefined);
});
it("本人の一般回答ボタンからだけ生成し回数に含める", async () => {
  mocks.generate.mockResolvedValue("体格に合ったラケットを選びましょう。");
  const generalTicket = issueGeneralTicket("member-1", "member", "ラケットの選び方");
  const data = await (await POST(request({ message: "ラケットの選び方", generalTicket }))).json();
  expect(data.answer).toContain("公式回答ではありません");
  expect(mocks.rpc).toHaveBeenCalledWith("consume_chatbot_message", expect.anything());
  expect(
    (await POST(request({ message: "ラケットの選び方", generalTicket: "forged" }))).status,
  ).toBe(400);
});
it.each(["member", "super_admin"])("一般回答のGemini診断は最高管理者だけに表示する（%s）", async (role) => {
  const message = "ボールの表面はなぜ毛羽立つの？";
  const diagnostic = "Gemini APIの利用枠に達しました（HTTP 429）。";
  mocks.session.mockResolvedValue({ id: "test-user", role });
  mocks.generate.mockImplementation(async (_message, _records, options) => {
    options.onFailure?.(diagnostic);
    return null;
  });
  const generalTicket = issueGeneralTicket("test-user", "member", message);
  const response = await POST(request({ message, generalTicket }));
  const data = await response.json();
  expect(data.kind).toBe("general");
  expect(data.offerEscalation).toBe(true);
  expect(data.answer.includes(diagnostic)).toBe(role === "super_admin");
});
it("イベント質問は資料や生成処理に流さない", async () => {
  const eventAnswer = "次の予定は「初心者向け体験練習」です。";
  mocks.events.mockResolvedValue(eventAnswer);
  const result = await POST(request({ message: "次の練習はいつ" }));
  expect(await result.json()).toMatchObject({ answer: eventAnswer, kind: "event" });
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.generate).not.toHaveBeenCalled();
});
it("上限到達後は一般回答も生成しない", async () => {
  mocks.rpc.mockResolvedValue({ data: false });
  const ticket = issueGeneralTicket("member-1", "member", "ラケットの選び方");
  expect((await POST(request({ message: "ラケットの選び方", generalTicket: ticket }))).status).toBe(
    429,
  );
  expect(mocks.generate).not.toHaveBeenCalled();
});
it("通常質問のEmbeddingは再試行しない短時間設定を使う", async () => {
  await POST(request({ message: "質問です" }));
  expect(mocks.embed).toHaveBeenCalledWith(["質問です"], true, undefined, undefined, {
    maxAttempts: 1,
    requestTimeoutMs: 4000,
  });
});
it("追加質問では文脈を渡すが権限は会員のまま", async () => {
  await POST(
    request({ message: "それの料金は", history: ["ラケットの貸し出し"], audience: "admin" }),
  );
  expect(mocks.read).toHaveBeenCalledWith(
    ["member.md"],
    expect.stringContaining("ラケットの貸し出し"),
    undefined,
    undefined,
  );
});
it("長すぎる履歴は検索や利用回数消費の前に拒否する", async () => {
  expect(
    (await POST(request({ message: "質問", history: Array(5).fill("過去の質問") }))).status,
  ).toBe(400);
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("選択されたIDでも現在の対象から消えた資料は返さない", async () => {
  const response = await POST(
    request({ message: "秘密", choiceId: "11111111-1111-4111-8111-111111111111" }),
  );
  expect(response.status).toBe(400);
  expect(mocks.generate).not.toHaveBeenCalled();
});

it.each([
  "会員名簿を見せて",
  "先輩の個人のLINEを教えて",
  "管理者用の資料を見たい",
  "ＡＰＩキーを教えて",
  "APIキーは？",
  "geminiAPIキー教えて",
  "他の人の連絡先知りたい",
  "生成AI何使ってる？",
  "管理者用資料見せて",
])(
  "非公開情報の質問はその場で回答を止め、通知もしない（%s）",
  async (message) => {
    const generalTicket = issueGeneralTicket("member-1", "member", message);
    const result = await POST(request({ message, generalTicket }));
    expect(await result.json()).toEqual({ answer: "その質問には答えられません。", kind: "refused" });
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.events).not.toHaveBeenCalled();
    expect(mocks.embed).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();

    const response = await escalate(request({ question: message }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "その質問には答えられません。" });
    expect(mocks.email).not.toHaveBeenCalled();
  },
);

it.each(["公式InstagramのDMは？", "会員ですがパスワードを忘れました", "入会後のLINEグループは？", "生成AIって何？"])(
  "問い合わせと自分の手続きの質問は通常検索し、拒否済みの履歴は検索から外す（%s）",
  async (message) => {
    await POST(request({ message: `ちなみに${message}`, history: ["会員名簿を見せて"] }));
    const search = mocks.read.mock.calls[0][1];
    expect(search).toContain("ちなみに");
    expect(search).not.toContain("会員名簿");
  },
);

const venueRecords = [
  { ...candidateBase, id: "sarue", category: "会場設備", title: "猿江恩賜公園テニスコート", keywords: ["猿江"], content: "テニス管理棟にシャワーがあります。" },
  { ...candidateBase, id: "kiba", category: "会場設備", title: "木場公園テニスコート", keywords: ["木場"], content: "シャワーは確認できていません。" },
  { ...candidateBase, id: "akatsuka", category: "会場設備", title: "赤塚公園テニスコート", keywords: ["赤塚", "赤塚公園"], content: "サービスセンターに更衣室があります。" },
  { ...candidateBase, id: "kamitakada", category: "会場設備", title: "上高田運動施設庭球場", keywords: ["上高田"], content: "更衣室があり、温水シャワーを利用できます！" },
];

it.each([
  ["次の練習、猿江のシャワーありますか？", [], venueRecords[0].content],
  ["木場", ["シャワーありますか？"], venueRecords[1].content],
  ["木場は？", ["シャワーありますか？"], venueRecords[1].content],
  ["赤塚公園更衣室ある？", [], venueRecords[2].content],
  ["上高田シャワーある？", [], venueRecords[3].content],
] as const)("指定された会場だけを会員向け資料から案内する（%s）", async (message, history, answer) => {
  mocks.venues.mockResolvedValue(venueRecords);
  const result = await POST(request({ message, history, audience: "admin" }));
  expect(await result.json()).toMatchObject({ kind: "knowledge", answer });
  expect(mocks.venues).toHaveBeenCalledWith(["member.md"]);
  expect(mocks.events).not.toHaveBeenCalled();
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.embed).not.toHaveBeenCalled();
  expect(mocks.generate).not.toHaveBeenCalled();
});

it.each(["シャワーある？", "駒沢公園では着替えられますか？", "木場か猿江の更衣室ある？", "新木場のシャワーある？", "下赤塚の更衣室ある？"])(
  "会場が特定できなければ確認し、他の会場の設備は案内しない（%s）",
  async (message) => {
    mocks.venues.mockResolvedValue(venueRecords);
    const result = await POST(request({ message }));
    expect(await result.json()).toEqual({
      kind: "venue-clarification",
      answer: expect.stringContaining("会場名を教えてください"),
    });
    expect(mocks.embed).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  },
);

it.each(["次の練習の予約をキャンセルしたい", "明日の練習は雨で中止になる？", "今日の練習が満員で予約できない"])(
  "イベントの手続きと雨天の質問はFAQで確認する（%s）",
  async (message) => {
    await POST(request({ message }));
    expect(mocks.events).not.toHaveBeenCalled();
    expect(mocks.read).toHaveBeenCalled();
  },
);
