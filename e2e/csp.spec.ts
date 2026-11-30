import { expect, test } from "@playwright/test";
import { loginAs } from "./quality-helpers";

test("CSP候補の違反をブラウザーで確認でき、ログインに影響しない", async ({ page }) => {
  await page.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ contentType: "text/css", body: "" }),
  );
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      if (event.disposition === "report" && event.blockedURI === "inline"
        && event.effectiveDirective === "script-src-elem") {
        document.documentElement.dataset.inlineCspReport = "true";
      }
    });
  });

  const response = await page.goto("/login");
  expect(response?.headers()["content-security-policy"]).not.toContain("script-src");
  expect(response?.headers()["content-security-policy-report-only"]).toContain("script-src 'self'");
  await expect(page.locator("html")).toHaveAttribute("data-inline-csp-report", "true");
  await loginAs(page);
});
