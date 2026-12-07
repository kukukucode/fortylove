import type { ChatbotKnowledge } from "../../lib/chatbot";

/**
 * 評価用コーパス。
 *
 * 本番のナレッジ本体は Supabase 上にあり repo には含まれないため、コーパスは
 * repo 内の既存テストフィクスチャに実際に登場するエントリだけを転記した。
 * 各エントリの出典は sourceNote に記載する（ファイル名は repo ルート相対）。
 * 本番データそのものではない点に注意（eval/chatbot/README.md 参照）。
 */
export type CorpusEntry = ChatbotKnowledge & { sourceNote: string };

const base = {
  category: "案内",
  priority: 0,
  is_active: true,
  source_kind: "markdown" as const,
};

export const corpus: CorpusEntry[] = [
  {
    ...base,
    id: "join-fee",
    title: "入会費はいくらですか？",
    content: "5000円です。",
    keywords: ["入会費"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（入会費フィクスチャ）/ supabase/tests/chatbot_indexed_retrieval.sql",
  },
  {
    ...base,
    id: "annual-fee",
    title: "会費はいくらですか",
    content: "年会費は3000円です。",
    keywords: [],
    source_kind: "faq",
    sourceNote: "lib/chatbot-retrieval.test.ts（fee フィクスチャ）",
  },
  {
    ...base,
    id: "camp-fee",
    title: "合宿費はいくらですか？",
    content: "8000円です。",
    keywords: ["いくら"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（camp-fee フィクスチャ）",
  },
  {
    ...base,
    id: "practice-frequency",
    title: "練習頻度",
    content: "週に2回です。",
    keywords: ["練習頻度"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（practice フィクスチャ）",
  },
  {
    ...base,
    id: "attendance-optional",
    title: "毎回参加は必須ですか？",
    content: "任意です。",
    keywords: ["参加"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（required フィクスチャ）",
  },
  {
    ...base,
    id: "tournament-fee",
    title: "大会の参加費",
    content: "参加費は別途かかります。",
    keywords: ["大会", "参加費"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（entry フィクスチャ）",
  },
  {
    ...base,
    id: "beginner-practice",
    title: "初心者の練習",
    content: "初心者も歓迎です。",
    keywords: ["練習"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（practice フィクスチャ）",
  },
  {
    ...base,
    id: "beginner-join",
    title: "初心者の参加",
    content: "初心者も歓迎しています。",
    keywords: ["初心者", "未経験", "テニス初めて"],
    priority: 10,
    category: "参加条件",
    sourceNote: "lib/chatbot.test.ts（knowledge フィクスチャ）",
  },
  {
    ...base,
    id: "ball-fee",
    title: "練習のボール代",
    content: "ボール代は会費に含まれています。",
    keywords: ["ボール"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（ball-fee フィクスチャ）",
  },
  {
    ...base,
    id: "equipment",
    title: "練習用具の案内",
    content: "練習用具は事前の案内をご確認ください。",
    keywords: ["ボール"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（equipment フィクスチャ）",
  },
  {
    ...base,
    id: "racket-loan",
    title: "貸出について",
    content: "集合時にお貸しできます。",
    keywords: ["ラケット", "貸し出し"],
    sourceNote: "supabase/tests/chatbot_indexed_retrieval.sql（loan フィクスチャ）",
  },
  {
    ...base,
    id: "belongings",
    title: "確認事項",
    content: "シューズを準備してください。",
    keywords: ["持ち物"],
    sourceNote: "supabase/tests/chatbot_indexed_retrieval.sql（content フィクスチャ）",
  },
  {
    ...base,
    id: "shoes",
    title: "靴？",
    content: "運動靴で参加できます。",
    keywords: ["靴"],
    sourceNote: "supabase/tests/chatbot_indexed_retrieval.sql（single フィクスチャ）",
  },
  {
    ...base,
    id: "work-balance",
    title: "バイトとの両立",
    content: "バイトとの両立の説明",
    keywords: ["バイト"],
    sourceNote: "lib/chatbot-retrieval.test.ts（work フィクスチャ）",
  },
  {
    ...base,
    id: "trial-practice",
    title: "体験練習",
    content: "体験練習の予約はアプリから。新歓の体験練習は無料です。",
    keywords: ["体験練習"],
    sourceNote: "app/api/chatbot/preview/route.test.ts（practice フィクスチャ）",
  },
  {
    ...base,
    id: "venue-sarue",
    title: "猿江恩賜公園テニスコート",
    content: "テニス管理棟にシャワーがあります。",
    keywords: ["猿江"],
    category: "会場設備",
    sourceNote: "app/api/chatbot/preview/route.test.ts（sarue フィクスチャ）",
  },
  {
    ...base,
    id: "venue-kiba",
    title: "木場公園テニスコート",
    content: "シャワーは確認できていません。",
    keywords: ["木場"],
    category: "会場設備",
    sourceNote: "app/api/chatbot/preview/route.test.ts（kiba フィクスチャ）",
  },
  {
    ...base,
    id: "venue-akatsuka",
    title: "赤塚公園テニスコート",
    content: "サービスセンターに更衣室があります。",
    keywords: ["赤塚", "赤塚公園"],
    category: "会場設備",
    sourceNote: "app/api/chatbot/preview/route.test.ts（akatsuka フィクスチャ）",
  },
  {
    ...base,
    id: "venue-kamitakada",
    title: "上高田運動施設庭球場",
    content: "更衣室があり、温水シャワーを利用できます！",
    keywords: ["上高田"],
    category: "会場設備",
    sourceNote: "app/api/chatbot/preview/route.test.ts（kamitakada フィクスチャ）",
  },
];
