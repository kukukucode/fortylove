export type RankedIds = string[];

export type CaseResult = {
  question: string;
  expected: string[];
  rankedIds: RankedIds;
  /** 期待エントリの最上位ランク（1始まり）。ヒットしなければ null */
  firstHitRank: number | null;
};

export type RetrievalMetrics = {
  positives: number;
  negatives: number;
  recallAt1: number;
  recallAt3: number;
  recallAt5: number;
  mrr: number;
  /** 負例で「何も返さなかった」割合 */
  negativeAccuracy: number;
  results: CaseResult[];
};

export function evaluateCases(
  cases: { question: string; expected: string[] }[],
  rank: (question: string) => RankedIds,
): RetrievalMetrics {
  const results: CaseResult[] = cases.map(({ question, expected }) => {
    const rankedIds = rank(question);
    const ranks = expected
      .map((id) => rankedIds.indexOf(id))
      .filter((index) => index >= 0)
      .map((index) => index + 1);
    return {
      question,
      expected,
      rankedIds,
      firstHitRank: ranks.length ? Math.min(...ranks) : null,
    };
  });
  const positives = results.filter((result) => result.expected.length > 0);
  const negatives = results.filter((result) => result.expected.length === 0);
  const recallAt = (k: number) =>
    positives.length
      ? positives.filter(
          (result) => result.firstHitRank !== null && result.firstHitRank <= k,
        ).length / positives.length
      : 0;
  return {
    positives: positives.length,
    negatives: negatives.length,
    recallAt1: recallAt(1),
    recallAt3: recallAt(3),
    recallAt5: recallAt(5),
    mrr: positives.length
      ? positives.reduce(
          (sum, result) => sum + (result.firstHitRank ? 1 / result.firstHitRank : 0),
          0,
        ) / positives.length
      : 0,
    negativeAccuracy: negatives.length
      ? negatives.filter((result) => result.rankedIds.length === 0).length /
        negatives.length
      : 1,
    results,
  };
}
