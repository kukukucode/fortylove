import { describe, expect, it } from "vitest";
import { rankKnowledgeAnswers } from "../../lib/chatbot";
import { corpus } from "./corpus";
import { goldenCases } from "./golden";
import { evaluateCases } from "./metrics";

/**
 * chatbot 語彙検索層の評価ゲート。
 *
 * 対象は lib/chatbot.ts の rankKnowledgeAnswers を、DB 由来の lexical_score /
 * semantic_score を付けずに（＝純粋な語彙層：NFKC 正規化＋日本語 bigram の
 * Dice 係数＋キーワード一致）呼んだ場合の順位付け。
 * Gemini 埋め込みによる意味検索と Supabase 側の字句検索は対象外
 * （eval/chatbot/README.md 参照）。
 *
 * ゲート条件は初回実測（2026-12-07 時点の実装）に基づく下限で、
 * 実測値そのものではなく、言い換えの追加などで多少揺れても落ちない
 * 水準に設定している。しきい値を下げる変更は、検索品質の後退を
 * 隠すためだけに行わないこと。
 *
 * 平均指標だけでは個別の重要質問の劣化を検出できないため、料金・
 * 参加条件・会場などの重要ケース（golden.ts の critical）には
 * ケース個別の成功条件も課す。CRITICAL_MAX_RANK は実測に基づく：
 * 重要ケースの最悪値は「年会費はいくらですか」の2位（2026-12-07 実測、
 * 他の重要ケースは全て1位）であり、これより緩めると個別劣化を
 * 検出できず、1位必須にすると現行の正しい挙動で落ちる。
 */
const GATE = {
  recallAt3: 0.85,
  mrr: 0.6,
  negativeAccuracy: 1,
};

/** ゴールデンセット自体の最低規模（ケースを削ってゲートを空転させない） */
const MIN_GOLDEN = {
  positives: 20,
  negatives: 4,
};

const CRITICAL_MAX_RANK = 2;

const metrics = evaluateCases(goldenCases, (question) =>
  rankKnowledgeAnswers(question, corpus).map((item) => item.record.id),
);

describe("chatbot 語彙検索の評価ゲート", () => {
  it("指標サマリを出力する", () => {
    const lines = metrics.results.map((result) => {
      const status =
        result.expected.length === 0
          ? result.rankedIds.length === 0
            ? "ok(負例)"
            : "NG(負例)"
          : result.forbiddenViolation
            ? "NG(禁止候補が上位)"
            : result.firstHitRank !== null
              ? `hit@${result.firstHitRank}`
              : "MISS";
      return `${status}\t${result.question}\t-> [${result.rankedIds.join(", ")}]`;
    });
    console.log(
      [
        `corpus=${corpus.length} positives=${metrics.positives} negatives=${metrics.negatives}`,
        `Recall@1=${metrics.recallAt1.toFixed(3)} Recall@3=${metrics.recallAt3.toFixed(3)} ` +
          `Recall@5=${metrics.recallAt5.toFixed(3)} MRR=${metrics.mrr.toFixed(3)} ` +
          `negativeAccuracy=${metrics.negativeAccuracy.toFixed(3)} ` +
          `forbiddenViolations=${metrics.forbiddenViolations}`,
        ...lines,
      ].join("\n"),
    );
    expect(metrics.positives).toBeGreaterThan(0);
  });

  it(`Recall@3 が ${GATE.recallAt3} 以上`, () => {
    expect(metrics.recallAt3).toBeGreaterThanOrEqual(GATE.recallAt3);
  });

  it(`MRR が ${GATE.mrr} 以上`, () => {
    expect(metrics.mrr).toBeGreaterThanOrEqual(GATE.mrr);
  });

  it("負例では何も返さない", () => {
    expect(metrics.negativeAccuracy).toBe(GATE.negativeAccuracy);
  });

  it("ゴールデンセットは正例・負例とも最低規模を満たす", () => {
    expect(metrics.positives).toBeGreaterThanOrEqual(MIN_GOLDEN.positives);
    expect(metrics.negatives).toBeGreaterThanOrEqual(MIN_GOLDEN.negatives);
  });

  it("紛らわしい候補（forbidden）が正解より上位に来ない", () => {
    expect(metrics.forbiddenViolations).toBe(0);
  });

  it(`重要ケースは個別に ${CRITICAL_MAX_RANK} 位以内でヒットする`, () => {
    const criticalQuestions = new Set(
      goldenCases.filter((c) => c.critical).map((c) => c.question),
    );
    expect(criticalQuestions.size).toBeGreaterThan(0);
    for (const result of metrics.results) {
      if (!criticalQuestions.has(result.question)) continue;
      expect(
        result.firstHitRank,
        `重要ケース「${result.question}」がヒットしていない`,
      ).not.toBeNull();
      expect(result.firstHitRank as number).toBeLessThanOrEqual(CRITICAL_MAX_RANK);
    }
  });

  it("ゴールデンセットの期待 id はすべてコーパスに存在する", () => {
    const ids = new Set(corpus.map((entry) => entry.id));
    for (const goldenCase of goldenCases) {
      for (const id of goldenCase.expected) expect(ids.has(id)).toBe(true);
      for (const id of goldenCase.forbidden ?? []) expect(ids.has(id)).toBe(true);
    }
  });
});
