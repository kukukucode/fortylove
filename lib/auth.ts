import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { SessionUser } from "./types";
import { db } from "./db";
import { readAuthLookup } from "./server/auth-lookup";

const COOKIE = "courtside_session";
const SESSION_MAX_AGE_SECONDS = 30 * 86400;
const secret = () => process.env.SESSION_SECRET ?? "";

type SessionAccount = SessionUser & { created_at: string };
type SessionPayload = SessionUser & { created_at?: string; exp: number };

function encode(value: object) {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  const signature = createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function decode(token?: string): SessionPayload | null {
  if (!token || !secret()) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", secret()).update(payload).digest("base64url");
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString()) as SessionPayload;
    return Number.isFinite(value.exp) && value.exp > Date.now() ? value : null;
  } catch { return null; }
}

export async function getSession() {
  const session = decode((await cookies()).get(COOKIE)?.value);
  if (!session || !Number.isInteger(session.session_version)) return null;
  const user = await readAuthLookup<SessionAccount>("session", () =>
    db().from("users")
      .select("id,name,role,session_version,created_at")
      .eq("id", session.id)
      .maybeSingle(),
  );
  if (!user || user.session_version !== session.session_version) return null;
  if (session.created_at === undefined) {
    // Older cookies carried only an expiry. Recover the issue time to reject cookies
    // from before a deleted user ID was restored as a new account row.
    const issuedAt = session.exp - SESSION_MAX_AGE_SECONDS * 1000;
    if (!(Date.parse(user.created_at) < issuedAt)) return null;
  } else if (user.created_at !== session.created_at) {
    return null;
  }
  return user;
}

export async function setSession({ id, name, role, session_version, created_at }: SessionAccount) {
  (await cookies()).set(COOKIE, encode({
    id, name, role, session_version, created_at,
    exp: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
  }), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSession() { (await cookies()).delete(COOKIE); }
