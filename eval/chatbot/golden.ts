/**
 * ゴールデンセット：想定質問 → 期待エントリ。
 *
 * - 質問文は、コーパス各エントリのタイトル／キーワードに対する自然な言い換え。
 *   タイトルそのままの質問は「入会金はいくら？」のような既存テストで実際に
 *   使われている表記ゆれ（入会金→入会費、レンタル→貸し出し）を含めて検証する。
 * - expected は「正解として許容するエントリ id の集合」。言い換え元が曖昧な
 *   質問（例：ボールの費用）では、同じキーワードを持つ複数エントリを許容する。
 * - expected が空のケースは「どのエントリも返してはいけない」負例。
 *   負例のうち2件は既存テスト（lib/chatbot-retrieval.test.ts /
 *   lib/chatbot.test.ts）で実際に使われている無関係質問をそのまま採用した。
 */
export type GoldenCase = {
  question: string;
  expected: string[];
  note?: string;
};

export const goldenCases: GoldenCase[] = [
  { question: "入会費はいくらですか", expected: ["join-fee", "annual-fee"] },
  {
    question: "入会金はいくら？",
    expected: ["join-fee"],
    note: "入会金→入会費の正規化（lib/chatbot-keywords.ts）を確認する。既存テストにも同趣旨のケースあり",
  },
  { question: "年会費はいくらですか", expected: ["annual-fee"] },
  { question: "合宿費はいくらですか", expected: ["camp-fee"] },
  { question: "合宿の費用はいくらですか", expected: ["camp-fee"] },
  { question: "練習頻度はどれくらいですか", expected: ["practice-frequency"] },
  { question: "毎回参加しないとだめですか", expected: ["attendance-optional"] },
  { question: "大会の参加費はいくらですか", expected: ["tournament-fee"] },
  {
    question: "初心者でも参加できますか",
    expected: ["beginner-join", "beginner-practice"],
  },
  { question: "テニス未経験でも大丈夫ですか", expected: ["beginner-join"] },
  { question: "ラケットの貸し出しはありますか", expected: ["racket-loan"] },
  {
    question: "レンタルラケットはありますか",
    expected: ["racket-loan"],
    note: "レンタル→貸し出しの正規化（lib/chatbot-keywords.ts）を確認する",
  },
  { question: "当日の持ち物を教えてください", expected: ["belongings"] },
  { question: "バイトと両立できますか", expected: ["work-balance"] },
  { question: "体験練習に参加したいです", expected: ["trial-practice"] },
  {
    question: "ボールの費用はかかりますか",
    expected: ["ball-fee", "equipment"],
    note: "キーワード「ボール」を共有する2エントリのどちらでも正解とする",
  },
  { question: "猿江のコートにシャワーはありますか", expected: ["venue-sarue"] },
  { question: "木場公園にシャワーはありますか", expected: ["venue-kiba"] },
  { question: "赤塚公園の更衣室はありますか", expected: ["venue-akatsuka"] },
  { question: "上高田の施設にシャワーはありますか", expected: ["venue-kamitakada"] },
  // 負例：資料にない話題は1件も返さないこと
  { question: "学食の営業時間", expected: [], note: "lib/chatbot-retrieval.test.ts の無関係質問" },
  { question: "会計担当者の電話番号は？", expected: [], note: "lib/chatbot.test.ts の無関係質問" },
  { question: "図書館の開館時間", expected: [] },
  { question: "明日の天気予報を教えて", expected: [] },
];
