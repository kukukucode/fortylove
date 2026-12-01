import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hasBearerSecret } from "@/lib/server/monitor-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!hasBearerSecret(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const year = new Date().getUTCFullYear();
  const { data, error } = await db().rpc("promote_member_grades", { p_year: year });
  if (error) return NextResponse.json({ error: "Grade promotion failed" }, { status: 500 });
  return NextResponse.json({ ok: true, ...(data as { updated: number; skipped: boolean }) });
}
