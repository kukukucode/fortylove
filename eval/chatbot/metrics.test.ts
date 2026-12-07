import { describe, expect, it } from "vitest";
import { evaluateCases, type EvalCase } from "./metrics";

/**
 * metrics.ts 自体の単体テスト。
 * 検索実装には触れず、順位リストを固定で返すスタブで指標計算だけを検証する。
 */
const stubRank =
  (table: Record<string, string[]>) =>
  (question: string): string[] =>
    table[question] ?? [];

describe("evaluateCases の指標計算", () => {
  const cases: EvalCase[] = [
    { question: "1位正解", expected: ["a"] },
    { question: "下位正解", expected: ["c"] },
    { question: "完全不一致", expected: ["d"] },
    { question: "負例で誤検出", expected: [] },
    { question: "負例で正しく無返答", expected: [] },
  ];
  const metrics = evaluateCases(
    cases,
    stubRank({
      "1位正解": ["a", "b"],
      下位正解: ["x", "y", "c"],
      完全不一致: ["x", "y"],
      負例で誤検出: ["x"],
      負例で正しく無返答: [],
    }),
  );

  it("1位正解は firstHitRank=1 になる", () => {
    expect(metrics.results[0].firstHitRank).toBe(1);
  });

  it("下位正解はその順位が firstHitRank になる", () => {
    expect(metrics.results[1].firstHitRank).toBe(3);
  });

  it("完全不一致は firstHitRank=null になる", () => {
    expect(metrics.results[2].firstHitRank).toBeNull();
  });

  it("Recall@k と MRR を正例3件から計算する", () => {
    expect(metrics.positives).toBe(3);
    expect(metrics.recallAt1).toBeCloseTo(1 / 3);
    expect(metrics.recallAt3).toBeCloseTo(2 / 3);
    expect(metrics.recallAt5).toBeCloseTo(2 / 3);
    expect(metrics.mrr).toBeCloseTo((1 + 1 / 3 + 0) / 3);
  });

  it("負例の誤検出は negativeAccuracy を下げる", () => {
    expect(metrics.negatives).toBe(2);
    expect(metrics.negativeAccuracy).toBeCloseTo(1 / 2);
  });

  it("forbidden が正解より上位に来たら違反として数える", () => {
    const withForbidden = evaluateCases(
      [
        { question: "違反", expected: ["ok"], forbidden: ["bad"] },
        { question: "正常", expected: ["ok"], forbidden: ["bad"] },
        { question: "負例", expected: [] },
      ],
      stubRank({
        違反: ["bad", "ok"],
        正常: ["ok", "bad"],
        負例: [],
      }),
    );
    expect(withForbidden.results[0].forbiddenViolation).toBe(true);
    expect(withForbidden.results[1].forbiddenViolation).toBe(false);
    expect(withForbidden.forbiddenViolations).toBe(1);
  });

  it("負例が0件なら negativeAccuracy を空転させずエラーにする", () => {
    expect(() =>
      evaluateCases([{ question: "正例のみ", expected: ["a"] }], stubRank({})),
    ).toThrow(/負例/);
  });

  it("正例が0件ならエラーにする", () => {
    expect(() =>
      evaluateCases([{ question: "負例のみ", expected: [] }], stubRank({})),
    ).toThrow(/正例/);
  });
});
