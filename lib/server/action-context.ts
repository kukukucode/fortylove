import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { readCurrentUser } from "./auth-lookup";

export async function requireSession() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export async function requireMember() {
  const session = await requireSession();
  if (session.role !== "member") redirect("/admin");
  return session;
}

export async function requireParticipant() {
  const session = await requireSession();
  if (session.role !== "member" && session.role !== "super_admin") redirect("/admin");
  return session;
}

export async function requireAdmin() {
  const session = await requireSession();
  const user = await readCurrentUser(session.id);
  if (!user || (user.role !== "admin" && user.role !== "super_admin")) redirect("/login");
  return user;
}

export async function requireSuperAdmin() {
  const user = await requireAdmin();
  if (user.role !== "super_admin") redirect("/admin");
  return user;
}
