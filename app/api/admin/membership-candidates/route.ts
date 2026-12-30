import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { isSameOriginRequest } from "@/lib/server/request-origin";
import { withAuthUnavailable } from "@/lib/server/auth-lookup";

const searchInput = z.object({ query: z.string().trim().min(1).max(100) });
const searchColumns = ["name", "university", "faculty", "department", "instagram_id"];

export const POST = withAuthUnavailable(async (request: Request) => {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const user = await getSession();
  if (user?.role !== "admin" && user?.role !== "super_admin")
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const input = searchInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Invalid search" }, { status: 400 });

  // Each escape passes through PostgREST's quoted grammar before reaching the SQL regex.
  const literal = input.data.query.replace(/[.*+?^${}()|[\]\\"]/g, (character) => {
    if (character === "\\") return character.repeat(4);
    return "\\".repeat(character === '"' ? 1 : 2) + character;
  });
  const quoted = '"' + literal + '"';
  const { data, error } = await db()
    .from("users")
    .select("id,name,university,faculty,department,grade,instagram_id,line_display_name,tennis_experience,has_racket,approved:membership_applications()")
    .eq("role", "member")
    .eq("approved.status", "approved")
    .is("approved", null)
    .or(searchColumns.map((column) => column + ".imatch." + quoted).join(","))
    .order("name")
    .order("id")
    .limit(8);
  if (error) return NextResponse.json({ error: "Search unavailable" }, { status: 503 });
  return NextResponse.json({ candidates: data }, { headers: { "Cache-Control": "no-store" } });
});
