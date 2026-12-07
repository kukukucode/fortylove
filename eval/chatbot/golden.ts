/**
 * ゴールデンセット：想定質問 → 期待エントリ。
 *
 * - 質問文は、コーパス各エントリのタイトル／キーワードに対する自然な言い換え。
 *   タイトルそのままの質問は「入会金はいくら？」のような既存テストで実際に
 *   使われている表記ゆれ（入会金→入会費、レンタル→貸し出し）を含めて検証する。
 * - expected は「正解として許容するエントリ id の集合」。別情報のエントリは
 *   混ぜない。たとえば入会費（join-fee：5000円）と年会費（annual-fee：
 *   年会費3000円）はコーパス上も別エントリの別情報なので、入会費の質問の
 *   正解は join-fee のみとし、annual-fee は forbidden に置く。
 * - forbidden は「正解より上位に来てはいけない紛らわしいエントリ id」。
 *   キーワードを共有するが質問への回答を持たないエントリ（例：ボールの
 *   費用の質問に対する equipment。本文に費用の回答がない）を置く。
 * - critical は料金・参加条件・会場などの重要意図の印。平均指標とは別に、
 *   ケース個別の成功条件（retrieval-eval.test.ts の CRITICAL_MAX_RANK）を課す。
 * - expected が空のケースは「どのエントリも返してはいけない」負例。
 *   負例のうち2件は既存テスト（lib/chatbot-retrieval.test.ts /
 *   lib/chatbot.test.ts）で実際に使われている無関係質問をそのまま採用した。
 */
export type GoldenCase = {
  question: string;
  expected: string[];
  forbidden?: string[];
  critical?: boolean;
  note?: string;
};

export const goldenCases: GoldenCase[] = [
  {
    question: "入会費はいくらですか",
    expected: ["join-fee"],
    forbidden: ["annual-fee"],
    critical: true,
    note: "入会費と年会費は別情報（コーパス join-fee / annual-fee）。年会費エントリを正解に混ぜない",
  },
  {
    question: "入会金はいくら？",
    expected: ["join-fee"],
    critical: true,
    note: "入会金→入会費の正規化（lib/chatbot-keywords.ts）を確認する。既存テストにも同趣旨のケースあり",
  },
  {
    question: "年会費はいくらですか",
    expected: ["annual-fee"],
    forbidden: ["join-fee"],
    critical: true,
    note: "年会費と入会費は別情報。入会費エントリを正解に混ぜない",
  },
  { question: "合宿費はいくらですか", expected: ["camp-fee"], critical: true },
  { question: "合宿の費用はいくらですか", expected: ["camp-fee"], critical: true },
  { question: "練習頻度はどれくらいですか", expected: ["practice-frequency"] },
  { question: "毎回参加しないとだめですか", expected: ["attendance-optional"], critical: true },
  { question: "大会の参加費はいくらですか", expected: ["tournament-fee"], critical: true },
  {
    question: "初心者でも参加できますか",
    expected: ["beginner-join", "beginner-practice"],
    critical: true,
  },
  { question: "テニス未経験でも大丈夫ですか", expected: ["beginner-join"], critical: true },
  { question: "ラケットの貸し出しはありますか", expected: ["racket-loan"] },
  {
    question: "レンタルラケットはありますか",
    expected: ["racket-loan"],
    note: "レンタル→貸し出しの正規化（lib/chatbot-keywords.ts）を確認する",
  },
  { question: "当日の持ち物を教えてください", expected: ["belongings"] },
  { question: "バイトと両立できますか", expected: ["work-balance"] },
  { question: "体験練習に参加したいです", expected: ["trial-practice"], critical: true },
  {
    question: "ボールの費用はかかりますか",
    expected: ["ball-fee"],
    forbidden: ["equipment"],
    critical: true,
    note: "equipment はキーワード「ボール」を共有するが本文に費用の回答がないため、正解ではなく紛らわしい候補として扱う",
  },
  { question: "猿江のコートにシャワーはありますか", expected: ["venue-sarue"], critical: true },
  { question: "木場公園にシャワーはありますか", expected: ["venue-kiba"], critical: true },
  { question: "赤塚公園の更衣室はありますか", expected: ["venue-akatsuka"], critical: true },
  { question: "上高田の施設にシャワーはありますか", expected: ["venue-kamitakada"], critical: true },
  // 負例：資料にない話題は1件も返さないこと
  { question: "学食の営業時間", expected: [], note: "lib/chatbot-retrieval.test.ts の無関係質問" },
  { question: "会計担当者の電話番号は？", expected: [], note: "lib/chatbot.test.ts の無関係質問" },
  { question: "図書館の開館時間", expected: [] },
  { question: "明日の天気予報を教えて", expected: [] },
];
