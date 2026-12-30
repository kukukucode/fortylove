import { NextResponse } from "next/server";
import { readCurrentUser, withAuthUnavailable } from "@/lib/server/auth-lookup";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { sendChatbotEscalationEmail } from "@/lib/chatbot-escalation-email";
import { db } from "@/lib/db";
import { canUseChatbot, type ChatbotRole } from "@/lib/chatbot-access";
import { chatbotRefusal, isRestrictedChatbotQuestion } from "@/lib/chatbot-question-policy";
import { checkChatbotRateLimit } from "@/lib/server/chatbot-rate-limit";
import { isSameOriginRequest } from "@/lib/server/request-origin";

const requestSchema = z.object({ question: z.string().trim().min(1).max(500) });

export const POST = withAuthUnavailable(async (request: Request) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "ログインが必要です。" }, { status: 401 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "許可されていません。" }, { status: 403 });
  const client = db();
  const user = await readCurrentUser(session.id);
  if (!user) return NextResponse.json({ error: "利用できません。" }, { status: 403 });

  const input = requestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "質問内容を確認してください。" }, { status: 400 });
  const { data: settings } = await client.from("app_settings").select("chatbot_admin_enabled,chatbot_member_enabled,chatbot_escalation_email").eq("id", 1).maybeSingle();
  if (!canUseChatbot(user.role as ChatbotRole, settings)) return NextResponse.json({ error: "チャットBotの利用は許可されていません。" }, { status: 403 });
  if (isRestrictedChatbotQuestion(input.data.question))
    return NextResponse.json({ error: chatbotRefusal }, { status: 400 });

  const storedQuestion = `【チャットBot】${input.data.question}`.slice(0, 500);
  const duplicateSince = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data: existing } = await client.from("faq_questions").select("id").eq("user_id", session.id).eq("question", storedQuestion).eq("status", "pending").gte("created_at", duplicateSince).limit(1).maybeSingle();
  if (existing) return NextResponse.json({ message: "すでに管理者の対応待ちへ登録されています。", id: existing.id });

  const limit = await checkChatbotRateLimit(client, "escalation", session.id);
  if (limit !== "allowed") {
    return NextResponse.json(
      { error: limit === "limited" ? "24時間以内の問い合わせ上限（5件）に達しました。" : "現在、問い合わせを受け付けられません。時間をおいてお試しください。" },
      { status: limit === "limited" ? 429 : 503 },
    );
  }

  const { data, error } = await client.from("faq_questions").insert({ user_id: session.id, question: storedQuestion, status: "pending" }).select("id").single();
  if (error || !data) return NextResponse.json({ error: "管理者へ通知できませんでした。" }, { status: 500 });
  await client.from("audit_logs").insert({ actor_id: session.id, action: "chatbot.escalation.request", target_type: "faq_question", target_id: data.id });
  const emailResult = await sendChatbotEscalationEmail({ recipient: settings?.chatbot_escalation_email ?? null, question: input.data.question, requesterName: user.name, questionId: data.id });
  await client.from("audit_logs").insert({ actor_id: session.id, action: `chatbot.escalation_email.${emailResult}`, target_type: "faq_question", target_id: data.id });
  const message = emailResult === "sent"
    ? "管理者へメールで通知し、対応待ちへ登録しました。"
    : emailResult === "recipient_not_configured"
      ? "対応待ちへ登録しました。通知先メールアドレスは未設定です。"
      : emailResult === "provider_not_configured"
        ? "対応待ちへ登録しました。メール送信設定が未完了です。"
        : "対応待ちへ登録しましたが、メール送信に失敗しました。";
  return NextResponse.json({ message, id: data.id, emailResult });
});
