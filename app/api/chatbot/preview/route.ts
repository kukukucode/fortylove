import { NextResponse } from "next/server";
import { withAuthUnavailable } from "@/lib/server/auth-lookup";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { canUseChatbot, chatbotSourcesForAudience, type ChatbotRole } from "@/lib/chatbot-access";
import {
  allowsGeneralAnswer,
  contextualizeQuestion,
  decideKnowledgeResponse,
  decideRankedKnowledgeResponse,
  directKnowledgeAnswer,
  knowledgeSource,
  knowledgeCitation,
  mergeKnowledgeCandidates,
  formatChatbotRecruitmentWording,
  isEventQuestion,
  rankKnowledgeAnswers,
  type ChatbotKnowledge,
  type KnowledgeDecision,
} from "@/lib/chatbot";
import { tokyoDateKey } from "@/lib/datetime";
import { generateGroundedAnswer } from "@/lib/gemini-chatbot";
import { matchChatbotTopics, normalizeChatbotLookupText } from "@/lib/chatbot-keywords";
import {
  chatbotRefusal,
  isRestrictedChatbotQuestion,
  isVenueEquipmentQuestion,
  matchVenueEquipment,
  venueEquipmentCategory,
} from "@/lib/chatbot-question-policy";

import { readKnowledge, readVenueEquipment } from "@/lib/server/knowledge-data";
import { answerEvents } from "@/lib/server/chatbot-events";
import { embedTexts } from "@/lib/embeddings";
import { issueGeneralTicket, verifyGeneralTicket } from "@/lib/server/general-answer-ticket";
import { checkChatbotRateLimit } from "@/lib/server/chatbot-rate-limit";
import { isSameOriginRequest } from "@/lib/server/request-origin";

const requestSchema = z.object({
  message: z.string().trim().min(1).max(500),
  audience: z.enum(["admin", "member"]).optional(),
  generalTicket: z.string().max(5000).optional(),
  choiceId: z.string().uuid().optional(),
  history: z.array(z.string().trim().min(1).max(500)).max(4).optional(),
});

function choiceResponse(records: ChatbotKnowledge[], generalTicket?: string) {
  const choices = records.slice(0, 3);
  return NextResponse.json({
    answer: "質問に近い内容が見つかりました！ 知りたい項目を選んでください。",
    source: "Markdown回答候補",
    kind: "choices",
    generalTicket,
    choices: choices.map((record, index) => ({
      id: record.id,
      label: String(index + 1),
      title: formatChatbotRecruitmentWording(record.title),
    })),
  });
}

function knowledgeResponse(record: ChatbotKnowledge) {
  return NextResponse.json({
    answer: formatChatbotRecruitmentWording(record.content),
    source: knowledgeSource(record),
    citations: [knowledgeCitation(record)],
    kind: "knowledge",
  });
}

function knowledgeUnavailable() {
  return NextResponse.json(
    { error: "回答資料を確認できませんでした。時間をおいてお試しください。" },
    { status: 503 },
  );
}

export const POST = withAuthUnavailable(async (request: Request) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "ログインが必要です。" }, { status: 401 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "許可されていません。" }, { status: 403 });
  const client = db();

  const input = requestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success)
    return NextResponse.json({ error: "質問は500文字以内で入力してください。" }, { status: 400 });

  const role = session.role as ChatbotRole;
  const { data: settings } = await client
    .from("app_settings")
    .select(
      "chatbot_admin_enabled,chatbot_member_enabled,chatbot_admin_sources,chatbot_member_sources,chatbot_fallback_message",
    )
    .eq("id", 1)
    .maybeSingle();
  if (!canUseChatbot(role, settings))
    return NextResponse.json({ error: "チャットBotの利用は許可されていません。" }, { status: 403 });
  const { message, choiceId, generalTicket: requestedGeneralTicket } = input.data;
  if (isRestrictedChatbotQuestion(message))
    return NextResponse.json({ answer: chatbotRefusal, kind: "refused" });
  const equipmentQuestion = isVenueEquipmentQuestion(message);
  const history = input.data.history?.filter((item) => !isRestrictedChatbotQuestion(item)) ?? [];
  const audience =
    role === "super_admin"
      ? (input.data.audience ?? "member")
      : role === "admin"
        ? "admin"
        : "member";
  const sourceNames = chatbotSourcesForAudience(audience, settings);
  if (
    requestedGeneralTicket &&
    (equipmentQuestion ||
      !allowsGeneralAnswer(message) ||
      !verifyGeneralTicket(requestedGeneralTicket, session.id, audience, message))
  ) {
    return NextResponse.json(
      { error: "この質問の一般回答は利用できません。もう一度質問してください。" },
      { status: 400 },
    );
  }
  if (role !== "super_admin") {
    const usageDate = tokyoDateKey(new Date());
    const { data: consumed, error: usageError } = await client.rpc("consume_chatbot_message", {
      p_user_id: session.id,
      p_usage_date: usageDate,
    });
    if (usageError)
      return NextResponse.json(
        { error: "利用回数を確認できませんでした。時間をおいてお試しください。" },
        { status: 503 },
      );
    if (!consumed)
      return NextResponse.json(
        {
          answer: "本日のチャット利用上限（10件）に達しました。",
          source: "1日10件まで",
          kind: "daily-limit",
          offerEscalation: true,
        },
        { status: 429 },
      );
  }

  if (requestedGeneralTicket) {
    const budget = await checkChatbotRateLimit(client, "generation");
    if (budget !== "allowed") {
      return NextResponse.json(
        { error: "一般的な回答は現在混み合っています。時間をおいてお試しください。" },
        { status: budget === "limited" ? 429 : 503 },
      );
    }
    let diagnostic: string | undefined;
    const answer = await generateGroundedAnswer(message, [], {
      general: true,
      audience,
      ...(role === "super_admin"
        ? { onFailure: (reason: string) => {
            diagnostic = reason;
          } }
        : {}),
    });
    return NextResponse.json({
      answer: answer
        ? `Fortyloveの公式回答ではありません。一般的な参考情報です。\n\n${answer}`
        : `一般的な回答を取得できませんでした。${diagnostic ?? "運営スタッフにご相談ください。"}`,
      kind: "general",
      offerEscalation: !answer,
    });
  }
  const lastQuestion = history.at(-1);
  const possibleVenueFollowup = lastQuestion && isVenueEquipmentQuestion(lastQuestion) && message.length <= 30;
  if (!choiceId && (equipmentQuestion || possibleVenueFollowup)) {
    let venues: ChatbotKnowledge[];
    try {
      venues = matchVenueEquipment(await readVenueEquipment(sourceNames), message, !equipmentQuestion);
    } catch {
      return knowledgeUnavailable();
    }
    if (venues.length === 1) return knowledgeResponse(venues[0]);
    if (venues.length > 1) {
      const names = [...new Set(venues.map((venue) => venue.title))];
      return NextResponse.json({
        answer: names.length > 1
          ? `どの会場について知りたいですか？ ${names.join("、")}の中から会場名を教えてください！`
          : "この会場の設備情報を確認できませんでした。公式InstagramのDMへお問い合わせください。",
        kind: "venue-clarification",
      });
    }
    if (equipmentQuestion || /(?:公園|コート|庭球場|センター)[？?。]*$/.test(message)) {
      return NextResponse.json({
        answer: "会場名を教えてください！ アプリのイベント詳細に記載されている名前で確認できます。会場名が合っていても案内が出ない場合は、公式InstagramのDMへお問い合わせください。",
        kind: "venue-clarification",
      });
    }
  }
  const question = choiceId
    ? message
    : contextualizeQuestion(message, history.filter((item) => !isVenueEquipmentQuestion(item)));
  if (!choiceId && isEventQuestion(question)) {
    try {
      return NextResponse.json({ answer: await answerEvents(question), kind: "event" });
    } catch {
      return NextResponse.json(
        { error: "開催情報を確認できませんでした。時間をおいてお試しください。" },
        { status: 503 },
      );
    }
  }
  let knowledge: ChatbotKnowledge[];
  const searchQuestion = choiceId ? question : normalizeChatbotLookupText(question);
  try {
    knowledge = await readKnowledge(sourceNames, searchQuestion, undefined, choiceId);
  } catch {
    return knowledgeUnavailable();
  }

  if (choiceId) {
    const selected = knowledge.find((record) => record.id === choiceId && record.category !== venueEquipmentCategory);
    if (!selected)
      return NextResponse.json(
        { error: "選択肢を確認できませんでした。もう一度質問してください。" },
        { status: 400 },
      );
    return knowledgeResponse(selected);
  }

  // Venue records are only evidence after an explicit venue match.
  knowledge = knowledge.filter((record) => record.category !== venueEquipmentCategory);
  // Rank once and check for a direct answer first; synthesis work is only
  // needed if the embedding path below does not produce a decision.
  const ranked = rankKnowledgeAnswers(question, knowledge).map((item) => item.record);
  const direct = directKnowledgeAnswer(question, ranked);
  let decision: KnowledgeDecision | null = direct ? { kind: "direct", record: direct } : null;
  if (!decision && await checkChatbotRateLimit(client, "embedding") === "allowed") {
    try {
      // Interactive chat must not inherit the long retry policy used by bulk imports.
      // If Gemini is busy, keyword retrieval remains available immediately.
      const [vector] = await embedTexts([question], true, undefined, undefined, {
        maxAttempts: 1,
        requestTimeoutMs: 4_000,
      });
      const candidates = await readKnowledge(sourceNames, searchQuestion, vector);
      decision = decideKnowledgeResponse(
        question,
        mergeKnowledgeCandidates(knowledge, candidates.filter((record) => record.category !== venueEquipmentCategory)),
      );
    } catch {
      /* Keyword retrieval remains available when the embedding service is unavailable. */
    }
  }
  decision ??= decideRankedKnowledgeResponse(question, ranked);
  if (decision.kind === "direct") {
    return knowledgeResponse(decision.record);
  }
  let choices: ChatbotKnowledge[] = [];
  if (decision.kind === "synthesize") {
    const synthesized = await checkChatbotRateLimit(client, "generation") === "allowed"
      ? await generateGroundedAnswer(question, decision.records, { audience })
      : null;
    if (synthesized) {
      return NextResponse.json({
        answer: formatChatbotRecruitmentWording(synthesized),
        source: decision.records.map(knowledgeSource).join("、"),
        citations: decision.records.map(knowledgeCitation),
        kind: "gemini",
      });
    }
    if (decision.records.length > 1) {
      choices = matchChatbotTopics(question, decision.records);
    }
  }

  const generalTicket =
    allowsGeneralAnswer(message) && allowsGeneralAnswer(question)
      ? issueGeneralTicket(session.id, audience, message)
      : undefined;
  if (choices.length) return choiceResponse(choices, generalTicket);

  const hasCandidates = decision.kind === "synthesize";
  const answer = hasCandidates
    ? generalTicket
      ? "資料からは答えが見つかりませんでした。よければ「一般的な回答を見る」から、参考情報を確認できます。"
      : "近そうな資料は見つかりました。知りたいことを、もう少し詳しく聞かせてもらえますか？"
    : "その質問については、資料から確認できませんでした。よければ、運営スタッフに聞くこともできます。";
  return NextResponse.json({
    answer,
    source: hasCandidates ? "Markdown回答候補" : undefined,
    kind: "fallback",
    offerEscalation: hasCandidates ? undefined : true,
    generalTicket,
  });
});
