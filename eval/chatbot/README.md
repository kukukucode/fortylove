# chatbot 検索評価ゲート

chatbot の検索品質が静かに後退しないようにするための、オフライン評価です。
外部 API（Gemini）にも DB（Supabase）にも接続しません。

## 実行方法

```bash
pnpm eval:chatbot
# または
npx vitest run eval/chatbot/retrieval-eval.test.ts
```

通常の `pnpm test` でも一緒に実行されます（vitest の対象範囲内）。

## 対象範囲

- 対象：`lib/chatbot.ts` の `rankKnowledgeAnswers` を、DB 由来の
  `lexical_score` / `semantic_score` を付けずに呼んだ場合の語彙層。
  すなわち NFKC 正規化＋日本語 bigram の Dice 係数スコアリングと
  キーワード一致（`lib/chatbot-keywords.ts` の正規化を含む）だけを測ります。
- 対象外：
  - Gemini 埋め込みによる意味検索（`lib/embeddings.ts`）。API キーと
    ネットワークが必要で、再現性のあるオフライン評価が成立しないため。
  - Supabase 側の字句検索 RPC（`search_chatbot_candidates` 等）。
    DB が必要なため。こちらは `supabase/tests/` の SQL テストが担当します。
  - 本番ナレッジ本体。本番データは Supabase 上にあり repo に含まれないため、
    コーパスは repo 内の既存テストフィクスチャに登場するエントリの転記です
    （`corpus.ts` の `sourceNote` 参照）。本番データの実分布とは異なります。

## 既知の限界

- 1文字キーワード（例：「靴」）は語彙層のキーワード一致の対象外
  （`keyword.length >= 2` 条件）のため、タイトルが短いエントリは
  言い換え質問で拾えない場合があります。ゴールデンセットには
  この限界に当たるケースを含めていません。
- 本文（content）は語彙層の順位付けに使われないため、本文だけに
  手がかりがある質問は対象外です。

## ファイル

- `corpus.ts` — 評価用コーパス（出典つき）
- `golden.ts` — 想定質問 → 期待エントリのゴールデンセット（正例20件・負例4件）。
  別情報のエントリは正解に混ぜず（例：入会費と年会費）、回答を持たない
  紛らわしいエントリは `forbidden`、料金・参加条件・会場などの重要ケースは
  `critical` として印を付ける
- `metrics.ts` — Recall@k / MRR / 負例正答率 / forbidden 違反の計算。
  正例・負例が最低件数に満たないケース集合はエラーにする
- `metrics.test.ts` — `metrics.ts` 自体の単体テスト（スタブ順位で計算だけを検証）
- `retrieval-eval.test.ts` — ゲート本体（平均指標のしきい値、forbidden 違反0件、
  重要ケース個別の順位条件、実測サマリ出力）
