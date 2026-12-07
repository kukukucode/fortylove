export type RankedIds = string[];

/**
 * 評価として成立するための最低ケース数。
 * 正例・負例のどちらかが不足するケース集合では、欠けた側の指標が
 * 空転する（例：負例0件で negativeAccuracy が常時 1 になる）ため、
 * evaluateCases は不足をエラーとして弾く。
 */
export const MIN_POSITIVE_CASES = 1;
export const MIN_NEGATIVE_CASES = 1;

export type EvalCase = {
  question: string;
  expected: string[];
  /** 正解より上位に来てはいけない紛らわしいエントリ id */
  forbidden?: string[];
};

export type CaseResult = {
  question: string;
  expected: string[];
  rankedIds: RankedIds;
  /** 期待エントリの最上位ランク（1始まり）。ヒットしなければ null */
  firstHitRank: number | null;
  /** forbidden エントリの最上位ランク（1始まり）。現れなければ null */
  forbiddenRank: number | null;
  /** forbidden が正解より上位（正解が無い場合は出現自体）なら true */
  forbiddenViolation: boolean;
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
  /** forbidden 違反があったケース数 */
  forbiddenViolations: number;
  results: CaseResult[];
};

export function evaluateCases(
  cases: EvalCase[],
  rank: (question: string) => RankedIds,
): RetrievalMetrics {
  const positiveCount = cases.filter((c) => c.expected.length > 0).length;
  const negativeCount = cases.length - positiveCount;
  if (positiveCount < MIN_POSITIVE_CASES || negativeCount < MIN_NEGATIVE_CASES) {
    throw new Error(
      `評価ケースが不足しています（正例 ${positiveCount} 件・負例 ${negativeCount} 件）。` +
        `正例は ${MIN_POSITIVE_CASES} 件以上、負例は ${MIN_NEGATIVE_CASES} 件以上必要です。`,
    );
  }
  const results: CaseResult[] = cases.map(({ question, expected, forbidden }) => {
    const rankedIds = rank(question);
    const ranks = expected
      .map((id) => rankedIds.indexOf(id))
      .filter((index) => index >= 0)
      .map((index) => index + 1);
    const firstHitRank = ranks.length ? Math.min(...ranks) : null;
    const forbiddenRanks = (forbidden ?? [])
      .map((id) => rankedIds.indexOf(id))
      .filter((index) => index >= 0)
      .map((index) => index + 1);
    const forbiddenRank = forbiddenRanks.length ? Math.min(...forbiddenRanks) : null;
    return {
      question,
      expected,
      rankedIds,
      firstHitRank,
      forbiddenRank,
      forbiddenViolation:
        forbiddenRank !== null &&
        (firstHitRank === null || forbiddenRank < firstHitRank),
    };
  });
  const positives = results.filter((result) => result.expected.length > 0);
  const negatives = results.filter((result) => result.expected.length === 0);
  const recallAt = (k: number) =>
    positives.filter(
      (result) => result.firstHitRank !== null && result.firstHitRank <= k,
    ).length / positives.length;
  return {
    positives: positives.length,
    negatives: negatives.length,
    recallAt1: recallAt(1),
    recallAt3: recallAt(3),
    recallAt5: recallAt(5),
    mrr:
      positives.reduce(
        (sum, result) => sum + (result.firstHitRank ? 1 / result.firstHitRank : 0),
        0,
      ) / positives.length,
    negativeAccuracy:
      negatives.filter((result) => result.rankedIds.length === 0).length /
      negatives.length,
    forbiddenViolations: results.filter((result) => result.forbiddenViolation).length,
    results,
  };
}
