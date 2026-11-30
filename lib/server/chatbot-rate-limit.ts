import { createHash } from "node:crypto";
import type { db } from "@/lib/db";

const limits = {
  generation: { windowSeconds: 60, maxRequests: 10 },
  embedding: { windowSeconds: 60, maxRequests: 60 },
  escalation: { windowSeconds: 24 * 60 * 60, maxRequests: 5 },
} as const;

export async function checkChatbotRateLimit(
  client: ReturnType<typeof db>,
  scope: "generation" | "embedding" | "escalation",
  subject = "all",
) {
  const { windowSeconds, maxRequests } = limits[scope];
  const key = createHash("sha256").update("chatbot\0" + scope + "\0" + subject).digest("hex");
  try {
    const { data, error } = await client.rpc("consume_request_rate_limit", {
      p_key_hash: key,
      p_window_seconds: windowSeconds,
      p_max_requests: maxRequests,
      p_block_seconds: 1,
    });
    if (error) return "unavailable";
    return data === true ? "allowed" : "limited";
  } catch {
    return "unavailable";
  }
}
