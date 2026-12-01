import { timingSafeEqual } from "node:crypto";

export function hasBearerSecret(request: Request, secret: string | undefined) {
  if (!secret) return false;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function isMonitorAuthorized(request: Request) {
  return hasBearerSecret(request, process.env.MONITOR_SECRET);
}
