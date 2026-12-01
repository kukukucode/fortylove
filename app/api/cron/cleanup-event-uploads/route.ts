import { NextRequest, NextResponse } from "next/server";
import { cleanupStaleEventDocumentUploads } from "@/lib/server/event-documents";
import { hasBearerSecret } from "@/lib/server/monitor-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!hasBearerSecret(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await cleanupStaleEventDocumentUploads();
  if (result.errors > 0) {
    return NextResponse.json({ error: "Storage cleanup was incomplete", ...result }, { status: 500 });
  }
  return NextResponse.json({ ok: true, ...result });
}
