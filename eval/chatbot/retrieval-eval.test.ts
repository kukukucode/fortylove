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
 */
const GATE = {
  recallAt3: 0.85,
  mrr: 0.6,
  negativeAccuracy: 1,
};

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
          `negativeAccuracy=${metrics.negativeAccuracy.toFixed(3)}`,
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

  it("ゴールデンセットの期待 id はすべてコーパスに存在する", () => {
    const ids = new Set(corpus.map((entry) => entry.id));
    for (const goldenCase of goldenCases) {
      for (const id of goldenCase.expected) expect(ids.has(id)).toBe(true);
    }
  });
});
