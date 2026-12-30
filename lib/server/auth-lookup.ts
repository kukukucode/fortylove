import { db } from "@/lib/db";
import type { SessionUser } from "@/lib/types";

const unavailableMessage = "一時的に認証を確認できません。時間をおいてお試しください。";

export class AuthUnavailableError extends Error {
  constructor() {
    super(unavailableMessage);
    this.name = "AuthUnavailableError";
  }
}

export async function readAuthLookup<T>(
  operation: "session" | "role",
  query: () => PromiseLike<{ data: T | null; error: unknown }>,
): Promise<T | null> {
  try {
    const { data, error } = await query();
    if (!error) return data;
  } catch {
    // Do not forward provider errors, which can contain private query context.
  }
  console.error("Authentication database lookup failed", { operation });
  throw new AuthUnavailableError();
}

export function readCurrentUser(id: string) {
  return readAuthLookup<Pick<SessionUser, "id" | "name" | "role">>("role", () =>
    db().from("users").select("id,name,role").eq("id", id).maybeSingle(),
  );
}

export function withAuthUnavailable<RequestType extends Request>(
  handler: (request: RequestType) => Promise<Response>,
) {
  return async (request: RequestType) => {
    try {
      return await handler(request);
    } catch (error) {
      if (!(error instanceof AuthUnavailableError)) throw error;
      return Response.json(
        { error: unavailableMessage },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
