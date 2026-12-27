import { findChatbotKeywordAnswer, matchChatbotTopics, normalizeChatbotLookupText } from "./chatbot-keywords";

export type ChatbotKnowledge = {
  id: string;
  title: string;
  content: string;
  category: string;
  keywords: string[];
  priority: number;
  is_active: boolean;
  source_name?: string | null;
  source_kind?: "faq" | "markdown";
  source_section?: string | null;
  document_id?: string | null;
  source_version?: number | null;
  updated_at?: string;
  lexical_score?: number;
  semantic_score?: number;
};

export type ChatbotEvent = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  location: string;
  capacity: number;
  description: string | null;
  reservations?: { status: string }[];
};

export function normalizeChatText(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("ja-JP")
    .replace(/[\s\p{P}\p{S}]/gu, "");
}

export function formatChatbotRecruitmentWording(text: string) {
  return text.replace(/(?:新歓の?[\t \u3000]*)?体験練習/g, "新歓練習");
}

// Takes text that normalizeChatText has already processed, so callers can
// build the question side once instead of once per record.
function bigrams(normalized: string) {
  if (normalized.length < 2) return new Set(normalized ? [normalized] : []);
  return new Set(
    Array.from({ length: normalized.length - 1 }, (_, index) => normalized.slice(index, index + 2)),
  );
}

function diceSimilarity(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const item of a) if (b.has(item)) overlap += 1;
  return (2 * overlap) / (a.size + b.size);
}

export type RankedKnowledge = {
  record: ChatbotKnowledge;
  score: number;
  semantic: number;
  keywordHits: number;
  similarity: number;
};

export type KnowledgeDecision =
  | { kind: "none" }
  | { kind: "direct"; record: ChatbotKnowledge }
  | { kind: "synthesize"; records: ChatbotKnowledge[] };

export const KNOWLEDGE_THRESHOLDS = {
  medium: 0.38,
  semanticMedium: 0.68,
};

export function mergeKnowledgeCandidates(lexical: ChatbotKnowledge[], semantic: ChatbotKnowledge[]) {
  const key = (record: ChatbotKnowledge) => `${record.source_kind ?? "markdown"}:${record.id}`;
  const merged = new Map(lexical.map((record) => [key(record), record]));
  for (const record of semantic) {
    const id = key(record);
    const previous = merged.get(id);
    merged.set(id, {
      ...record,
      lexical_score: Math.max(previous?.lexical_score ?? 0, record.lexical_score ?? 0),
    });
  }
  return [...merged.values()];
}

export function rankKnowledgeAnswers(
  question: string,
  records: ChatbotKnowledge[],
  semanticScores: Record<string, number> = {},
): RankedKnowledge[] {
  const normalized = normalizeChatText(question);
  const lookupQuestion = normalizeChatbotLookupText(question);
  const normalizedLookup = normalizeChatText(lookupQuestion);
  const questionBigrams = bigrams(normalizedLookup);
  // Same-topic FAQ is authoritative; otherwise prefer the newest revision.
  // Keep the normalized title alongside the record so it is computed once,
  // not again for exact-match checks and every sort comparison.
  const topics = new Map<string, ChatbotKnowledge>();
  for (const record of records.filter((item) => item.is_active)) {
    const key = normalizeChatText(record.title);
    const previous = topics.get(key);
    if (
      !previous ||
      (record.source_kind === "faq" && previous.source_kind !== "faq") ||
      (record.source_kind === previous.source_kind &&
        (record.updated_at ?? "") > (previous.updated_at ?? ""))
    )
      topics.set(key, record);
  }
  const candidates = [...topics.entries()]
    .map(([normalizedTitle, record]) => {
      const keywordHits = record.keywords.filter((word) => {
        const keyword = normalizeChatText(normalizeChatbotLookupText(word));
        return keyword.length >= 2 && normalizedLookup.includes(keyword);
      }).length;
      const similarity = diceSimilarity(
        questionBigrams,
        bigrams(normalizeChatText(normalizeChatbotLookupText(record.title))),
      );
      const semantic = semanticScores[record.id] ?? record.semantic_score ?? 0;
      const exact = normalized === normalizedTitle;
      // One common word is a candidate, never sufficient evidence for a direct answer.
      const lexical =
        record.lexical_score ??
        (exact
          ? 1
          : Math.min(
              0.95,
              Math.max(keywordHits ? 0.42 : 0, similarity * 0.65 + Math.min(keywordHits, 2) * 0.2),
            ));
      const score = Math.max(
        lexical,
        semantic >= KNOWLEDGE_THRESHOLDS.semanticMedium ? semantic : 0,
      );
      return { record, score, keywordHits, similarity, semantic, lexical, exact };
    })
    .filter((item) => item.score >= KNOWLEDGE_THRESHOLDS.medium);
  const tie = (a: (typeof candidates)[number], b: (typeof candidates)[number]) =>
    b.record.priority - a.record.priority ||
    (b.record.updated_at ?? "").localeCompare(a.record.updated_at ?? "") ||
    a.record.id.localeCompare(b.record.id);
  const lexical = [...candidates]
    .filter((item) => item.lexical >= KNOWLEDGE_THRESHOLDS.medium)
    .sort((a, b) => b.lexical - a.lexical || tie(a, b));
  const semantic = [...candidates]
    .filter((item) => item.semantic >= KNOWLEDGE_THRESHOLDS.semanticMedium)
    .sort((a, b) => b.semantic - a.semantic || tie(a, b));
  const scores = new Map<(typeof candidates)[number], number>();
  for (const list of [lexical, semantic]) {
    list.forEach((item, rank) => scores.set(item, (scores.get(item) ?? 0) + 1 / (61 + rank)));
  }
  return candidates.sort(
    (a, b) =>
      Number(b.exact) - Number(a.exact) ||
      (scores.get(b) ?? 0) - (scores.get(a) ?? 0) ||
      b.record.priority - a.record.priority ||
      a.record.id.localeCompare(b.record.id),
  );
}

// Direct-answer check only, so callers that may re-rank with more candidates
// (e.g. after embedding search) do not pay for synthesis work they discard.
export function directKnowledgeAnswer(
  question: string,
  ranked: ChatbotKnowledge[],
): ChatbotKnowledge | null {
  const best = ranked[0];
  if (!best) return null;
  if (normalizeChatText(question) === normalizeChatText(best.title)) return best;
  return findChatbotKeywordAnswer(question, ranked);
}

export function decideRankedKnowledgeResponse(
  question: string,
  ranked: ChatbotKnowledge[],
): KnowledgeDecision {
  if (!ranked.length) return { kind: "none" };
  const entry = directKnowledgeAnswer(question, ranked);
  if (entry) return { kind: "direct", record: entry };

  const topical = matchChatbotTopics(question, ranked);
  const topicalSet = new Set(topical);
  const candidates = [...topical, ...ranked.filter((record) => !topicalSet.has(record))];
  const seen = new Set<string>();
  const distinct = candidates.filter((record) => {
    const key = record.content.normalize("NFKC").replace(/\s+/g, " ").trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { kind: "synthesize", records: distinct.slice(0, 3) };
}

export function decideKnowledgeResponse(
  question: string,
  records: ChatbotKnowledge[],
  semanticScores: Record<string, number> = {},
): KnowledgeDecision {
  return decideRankedKnowledgeResponse(
    question,
    rankKnowledgeAnswers(question, records, semanticScores).map((item) => item.record),
  );
}

export function knowledgeSource(record: ChatbotKnowledge) {
  return `${record.source_kind === "faq" ? "公開FAQ" : (record.source_name ?? "Markdown")}${record.source_version ? ` / v${record.source_version}` : ""} / ${record.source_section ?? record.title}`;
}

export function knowledgeCitation(record: ChatbotKnowledge) {
  return {
    id: record.id,
    documentId: record.document_id ?? null,
    version: record.source_version ?? null,
    section: record.source_section ?? record.title,
    sourceName: record.source_name ?? null,
    kind: record.source_kind ?? "markdown",
  };
}

// History is untrusted search context, never authorization or authoritative evidence.
export function contextualizeQuestion(question: string, history: string[] = []) {
  const follows = (value: string) =>
    /^(それ|その|こちら|そこ|では|じゃあ|あと|ちなみに)|^(場所|日時|何時|いつ|費用|持ち物|空席|料金)(は|も|について|[？?])/.test(
      value.trim(),
    );
  if (!follows(question)) return question;
  const recent = history.slice(-4).filter((item) => item.trim());
  const anchor = recent.findLastIndex((item) => !follows(item));
  const context = recent
    .slice(anchor < 0 ? -1 : anchor)
    .map((item) => item.slice(0, 500))
    .join("\n");
  return context ? `${context}\n追加の質問: ${question}` : question;
}

export function findKnowledgeAnswer(question: string, records: ChatbotKnowledge[]) {
  const decision = decideKnowledgeResponse(question, records);
  return decision.kind === "direct" ? decision.record : null;
}

// Static word lists are normalized once at module load, not per question.
const normalizedWords = (words: string[]) => words.map((word) => normalizeChatText(word));
const eventSubjectWords = normalizedWords(["新歓", "イベント", "練習", "予定", "合宿", "大会", "交流会"]);
const eventDetailWords = normalizedWords([
  "開催",
  "次回",
  "次の",
  "いつ",
  "何時",
  "日程",
  "どこ",
  "場所",
  "空き",
  "空席",
  "定員",
  "入れる",
  "一覧",
  "今月",
  "来月",
  "月の",
  "今週",
  "来週",
  "今日",
  "明日",
  "明後日",
]);
const recruitingPeriodWords = normalizedWords(["いつまで", "募集期間", "受付期間", "新歓期間"]);
const seatWords = normalizedWords(["空き", "空席", "定員", "入れる"]);
const locationWords = normalizedWords(["どこ", "場所"]);
const eventStartFormatter = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function isEventQuestion(question: string) {
  const normalized = normalizeChatText(question);
  const asksRecruitingPeriod = recruitingPeriodWords.some((word) => normalized.includes(word));
  const asksEventProcedure =
    /キャンセル(?!され|にな)|取り消|遅刻|雨天|雨(?:で|の場合|が降|$)|荒天|台風|中止|予約なし|当日予約|予約(?:の?方法|できな|取れな)|満員(?:の|だっ|なら|でも)/.test(
      normalized,
    );
  if (asksRecruitingPeriod || asksEventProcedure) return false;
  const hasSubject = eventSubjectWords.some((word) => normalized.includes(word));
  const hasDetail =
    eventDetailWords.some((word) => normalized.includes(word)) || /\d{1,2}月/.test(normalized);
  return (
    hasDetail &&
    (hasSubject || /[「『].+[」』]/.test(question) || seatWords.some((word) => normalized.includes(word)))
  );
}

export function formatEventAnswer(question: string, event: ChatbotEvent) {
  const reserved =
    event.reservations?.filter((reservation) => reservation.status === "reserved").length ?? 0;
  const seats = Math.max(0, event.capacity - reserved);
  const startsAt = eventStartFormatter.format(new Date(event.starts_at));
  const normalized = normalizeChatText(question);
  if (seatWords.some((word) => normalized.includes(word))) {
    return `${event.title}は、回答時点であと${seats}名分の空きがあります。参加枠は予約時に改めて確定します。`;
  }
  if (locationWords.some((word) => normalized.includes(word))) {
    return `${event.title}は${event.location}で開催します。開始は${startsAt}です。`;
  }
  return `次の予定は「${event.title}」です。${startsAt}から、${event.location}で開催します。${event.description ? `内容は「${event.description}」です。` : ""}`;
}

// General answers are limited to clearly general topics. Club-specific decisions are never inferred.
export function allowsGeneralAnswer(question: string) {
  const q = normalizeChatText(question);
  if (
    /fortylove|フォーティ|このサークル|そちら|会費|参加費|料金|入会|参加条件|日程|退会|連絡先|個人情報|受付|新歓|予約|規則|ルール変更/.test(
      q,
    )
  )
    return false;
  if (/ボール/.test(q) && /表面|毛羽|けば|フェルト|素材|構造|中身/.test(q)) return true;
  return /テニスのルール|テニスの得点|ラケットの選び方|テニスの持ち物|テニス用語|サーブの練習|フォアハンド|バックハンド|勉強と部活の両立/.test(
    q,
  );
}
