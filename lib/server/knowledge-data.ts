import { db } from "@/lib/db";
import type { ChatbotKnowledge } from "@/lib/chatbot";
import { venueEquipmentCategory } from "@/lib/chatbot-question-policy";

const migrationProbeIntervalMs = 60_000;
let checkIndexedSearchAfter = 0;

export async function readKnowledge(
  sourceNames: string[],
  question: string,
  vector?: number[],
  choiceId?: string,
): Promise<ChatbotKnowledge[]> {
  const client = db();
  const parameters = {
    p_sources: sourceNames,
    p_question: question,
    p_query: vector ?? null,
    p_choice: choiceId ?? null,
  };
  if (Date.now() >= checkIndexedSearchAfter) {
    const { data, error } = await client.rpc("search_chatbot_candidates", parameters);
    // During rollout an older database may still have only the original RPC.
    if (error?.code !== "PGRST202") return requireCandidates(data, error, sourceNames);
    checkIndexedSearchAfter = Date.now() + migrationProbeIntervalMs;
  }
  const { data, error } = await client.rpc("search_chatbot_knowledge", parameters);
  return requireCandidates(data, error, sourceNames);
}

export async function readVenueEquipment(sourceNames: string[]): Promise<ChatbotKnowledge[]> {
  if (!sourceNames.length) return [];
  // Apply the same publication and audience filters as the search RPC. Venue aliases
  // are compared explicitly, so a relevant venue cannot fall below a ranking cutoff.
  const { data, error } = await db()
    .from("chatbot_knowledge")
    .select("id,title,content,category,keywords,priority,is_active,source_name,source_section,document_id,source_version")
    .eq("category", venueEquipmentCategory)
    .eq("source_type", "markdown")
    .eq("is_active", true)
    .in("source_name", sourceNames);
  // The query above already restricts category; requireCandidates still
  // re-checks publication and source scope as a guard.
  return requireCandidates(
    data?.map((record) => ({ ...record, source_kind: "markdown" })),
    error,
    sourceNames,
  );
}

function requireCandidates(data: unknown, error: unknown, sourceNames: string[]): ChatbotKnowledge[] {
  // Both RPCs enforce the same scope; never substitute unrestricted reads.
  if (error || !Array.isArray(data)) throw new Error("回答資料を取得できませんでした。");
  const allowedSources = new Set(sourceNames);
  return (data as ChatbotKnowledge[]).filter((record) => record?.is_active === true && (
    record.source_kind === "faq" ||
    (record.source_kind === "markdown" && allowedSources.has(record.source_name ?? ""))
  ));
}
