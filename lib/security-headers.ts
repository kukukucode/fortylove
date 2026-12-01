export const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
];

function httpOrigin(value: string | undefined) {
  if (!value) return [];
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? [url.origin] : [];
  } catch {
    return [];
  }
}

export function securityHeadersForBuild(env: Readonly<Record<string, string | undefined>>) {
  const reportOnly = env.VERCEL_ENV === "production" ||
    (env.FORTYLOVE_CSP_REPORT_ONLY === "1" && env.VERCEL !== "1" && !env.VERCEL_ENV);
  if (!reportOnly) {
    return securityHeaders;
  }

  const storage = httpOrigin(env.NEXT_PUBLIC_SUPABASE_URL);
  const sentry = httpOrigin(env.NEXT_PUBLIC_SENTRY_DSN);
  return [
    ...securityHeaders,
    {
      key: "Content-Security-Policy-Report-Only",
      value: [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        ["img-src 'self' data: blob:", ...storage].join(" "),
        ["connect-src 'self'", ...new Set([...storage, ...sentry])].join(" "),
        "worker-src 'self' blob:",
        "frame-src 'none'",
        "frame-ancestors 'none'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join("; "),
    },
  ];
}
