import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { adminId, assertDb, eventId, loginAs, memberId, qualityDb, superAdminId } from "./quality-helpers";

test.beforeAll(async () => {
  await assertDb(qualityDb.from("login_rate_limits").delete().neq("key_hash", ""));
  await assertDb(qualityDb.from("users").delete().like("name", "Quality Registration %"));
});

test("実DB: 会員と管理者のAPI操作を権限で制限する", async ({ page }) => {
  const documents = "/api/admin/chatbot/documents?source=quality.md";
  await loginAs(page);
  expect((await page.request.get(documents)).status()).toBe(403);
  expect((await page.request.post("/api/admin/event-document-upload", {
    headers: { origin: new URL(page.url()).origin },
    data: { fileName: "quality.pdf", fileSize: 8, fileType: "application/pdf" },
  })).status()).toBe(403);

  await page.context().clearCookies();
  await loginAs(page, "Admin");
  expect((await page.request.get(documents)).status()).toBe(403);
});

test("実DB: 新歓受付の検索は管理者に限定し、入会済みの候補を除外する", async ({ page }) => {
  const id = randomUUID();
  await assertDb(qualityDb.from("users").insert({
    id, name: 'Quality Candidate "Quote" (50%) \\ Sample', password_hash: "fixture-only",
    university: "早稲田大学", faculty: "法学部", role: "member",
  }));
  try {
    await loginAs(page);
    const search = () => page.request.post("/api/admin/membership-candidates", {
      headers: { origin: new URL(page.url()).origin },
      data: { query: 'candidate "quote" (50%) \\ sample' },
    });
    expect((await search()).status()).toBe(403);
    await page.context().clearCookies();
    await loginAs(page, "Admin");
    const candidates = await search();
    expect(candidates.status()).toBe(200);
    expect((await candidates.json()).candidates).toMatchObject([{ id }]);

    await assertDb(qualityDb.from("membership_applications").insert({ user_id: id, status: "approved" }));
    const approved = await search();
    expect(approved.status()).toBe(200);
    expect((await approved.json()).candidates).toEqual([]);
  } finally {
    await assertDb(qualityDb.from("users").delete().eq("id", id));
  }
});

test("実DB: 管理イベントの一覧を20件ずつ移動できる", async ({ page }) => {
  const startsAt = Date.now() + 35 * 86400_000;
  const events = Array.from({ length: 21 }, (_, index) => ({
    id: randomUUID(), title: `Quality Page Event ${index}`, event_type: "tennis",
    starts_at: new Date(startsAt + index * 86400_000).toISOString(),
    ends_at: new Date(startsAt + index * 86400_000 + 3600_000).toISOString(),
    location: "テスト会場", capacity: 5,
  }));
  await assertDb(qualityDb.from("events").insert(events));
  try {
    await loginAs(page, "Admin");
    await page.goto("/admin/events");
    await expect(page.locator(".admin-event")).toHaveCount(20);
    const nav = page.getByRole("navigation", { name: "イベントのページ" });
    await nav.getByRole("link", { name: "次へ" }).click();
    await expect(page).toHaveURL(/view=upcoming&page=2/);
    await expect(page.getByRole("heading", { name: "Quality Page Event 20" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "前へ" })).toBeVisible();
  } finally {
    await assertDb(qualityDb.from("events").delete().in("id", events.map(({ id }) => id)));
  }
});

test("実DB: 会員ログイン→予約→キャンセルとDB状態を確認", async ({ page }) => {
  await assertDb(qualityDb.from("reservations").delete().eq("user_id", memberId).eq("event_id", eventId));
  await loginAs(page);
  await page.goto("/events");
  const card = page.locator(".event-gallery-card").filter({ hasText: "Quality Reservation Event" });
  await card.click();
  const detail = page.getByRole("dialog", { name: /Quality Reservation Event/ });
  await detail.getByRole("button", { name: "予約する", exact: true }).click();
  await page.getByRole("dialog", { name: "操作の確認" }).getByRole("button", { name: "予約を確定" }).click();
  await expect(detail.getByRole("button", { name: "予約済み", exact: true })).toBeVisible();
  const reserved = await assertDb(qualityDb.from("reservations").select("status").eq("user_id", memberId).eq("event_id", eventId).single());
  expect(reserved.data?.status).toBe("reserved");
  await detail.getByRole("button", { name: "予約済み", exact: true }).click();
  await page.getByRole("dialog", { name: "操作の確認" }).getByRole("button", { name: "予約を取り消す" }).click();
  await expect(detail.getByRole("button", { name: "予約する", exact: true })).toBeVisible();
  const cancelled = await assertDb(qualityDb.from("reservations").select("status").eq("user_id", memberId).eq("event_id", eventId).single());
  expect(cancelled.data?.status).toBe("cancelled");
});

test("実DB: 新規登録で会員を作成し、平文パスワードを保存しない", async ({ page }) => {
  const name = `Quality Registration ${Date.now()}`;
  await page.goto("/register");
  await page.locator('[name="name"]').fill(name);
  await page.locator('[name="university_choice"]').selectOption("早稲田大学");
  await page.locator('[name="faculty_choice"]').selectOption("法学部");
  await page.locator('[name="has_racket"]').selectOption("false");
  await page.locator('[name="password"]').fill("QualityNew!123");
  await page.getByRole("button", { name: "新歓受付に登録する" }).click();
  await expect(page).toHaveURL(/\/home/);
  const { data } = await assertDb(qualityDb.from("users").select("id,role,password_hash").eq("name", name).single());
  expect(data?.role).toBe("member"); expect(data?.password_hash).toMatch(/^\$2/);
  expect(JSON.stringify(await page.evaluate(() => ({ ...sessionStorage })))).not.toContain("QualityNew!123");
});

test("実DB: adminはイベントを作成・削除できるが通知設定へ入れない", async ({ page }) => {
  await assertDb(qualityDb.from("events").delete().eq("title", "Quality Created Event"));
  await loginAs(page, "Admin"); await page.goto("/admin/events");
  await page.locator(".create-panel > summary").click();
  const form = page.locator(".create-panel form");
  await form.locator('[name="title"]').fill("Quality Created Event");
  await form.locator('[name="location"]').fill("テスト会場");
  await form.locator('[name="starts_at"]').fill("2030-04-10T10:00");
  await form.locator('[name="ends_at"]').fill("2030-04-10T12:00");
  await form.locator('[name="capacity"]').fill("5");
  await form.getByRole("button", { name: "予定を作成" }).click();
  const created = page.locator(".admin-event").filter({ hasText: "Quality Created Event" });
  await expect(created).toBeVisible();
  await created.getByRole("button", { name: "削除", exact: true }).click();
  await page.getByRole("dialog", { name: "操作の確認" }).getByRole("button", { name: "削除", exact: true }).click();
  await expect(created).toHaveCount(0);
  await page.goto("/admin/settings"); await expect(page).toHaveURL(/\/admin$/);
});

test("実DB: memberの管理画面アクセスと古いセッションを拒否する", async ({ page }) => {
  await loginAs(page); await page.goto("/admin/events"); await expect(page).toHaveURL(/\/login$/);
  await loginAs(page, "Admin");
  const session = await page.context().cookies();
  await assertDb(qualityDb.rpc("set_user_role_atomic", {
    p_actor: superAdminId,
    p_user_id: adminId,
    p_role: "member",
  }));
  try {
    await page.context().addCookies(session); await page.goto("/admin/events"); await expect(page).toHaveURL(/\/login$/);
  } finally {
    await assertDb(qualityDb.rpc("set_user_role_atomic", {
      p_actor: superAdminId,
      p_user_id: adminId,
      p_role: "admin",
    }));
  }
});

test("実DB: super_adminの通知先設定は保存・監査される", async ({ page }) => {
  await assertDb(qualityDb.from("ops_notification_settings").update({ health_enabled: false }).eq("id", 1));
  await loginAs(page, "Owner"); await page.goto("/admin/settings");
  await page.getByLabel("通知先メールアドレス").fill("quality-ops@example.com");
  await page.getByLabel("障害・復旧を通知する").check();
  await page.getByRole("button", { name: "通知設定を保存" }).click();
  await expect(page.getByRole("status")).toContainText("監視通知の設定を保存しました");
  await expect(page.getByLabel("障害・復旧を通知する")).toBeChecked();
  const { data } = await assertDb(qualityDb.from("ops_notification_settings").select("email,health_enabled").eq("id", 1).single());
  expect(data).toMatchObject({ email: "quality-ops@example.com", health_enabled: true });
  const audit = await assertDb(qualityDb.from("audit_logs").select("action").eq("action", "ops.notification.settings.update"));
  expect(audit.data!.length).toBeGreaterThan(0);
  await page.getByLabel("障害・復旧を通知する").uncheck();
  await page.getByRole("button", { name: "通知設定を保存" }).click();
  await expect(page.getByRole("button", { name: "通知設定を保存" })).toBeEnabled();
  await expect(page.getByLabel("障害・復旧を通知する")).not.toBeChecked();
  await expect.poll(async () => (await assertDb(qualityDb.from("ops_notification_settings").select("health_enabled").eq("id", 1).single())).data?.health_enabled).toBe(false);
  await page.reload();
  await expect(page.getByLabel("障害・復旧を通知する")).not.toBeChecked();
});

test("主要レスポンスに安全ヘッダー、HealthはDB実測・認証必須設定は非公開", async ({ request }) => {
  const live = await request.get("/api/health"); expect(await live.json()).toEqual({ status: "ok" });
  const health = await request.get("/api/health", { headers: { authorization: "Bearer quality-monitor-secret" } }); expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: "ok", database: "ok" });
  for (const path of ["/login", "/register", "/api/health"]) {
    const result = await request.get(path);
    expect(result.headers()["x-content-type-options"]).toBe("nosniff");
    expect(result.headers()["x-frame-options"]).toBe("DENY");
    expect(result.headers()["strict-transport-security"]).toBe("max-age=31536000");
    expect(result.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(result.headers()["x-powered-by"]).toBeUndefined();
  }
  expect((await request.get("/api/ops/monitor-config")).status()).toBe(401);
  const settings = await request.get("/api/ops/monitor-config", { headers: { authorization: "Bearer quality-monitor-secret" } });
  expect(settings.status()).toBe(200); expect(settings.headers()["cache-control"]).toBe("no-store");
});

test("実DB: 有効なMarkdownを保存名のまま削除し、両方の参照設定を解除する", async ({ page }) => {
  const sourceName = " 現行用テスト.md";
  const markdown = "## 現行用テスト\n動作確認用の会費情報です。";
  const { data: previous } = await assertDb(qualityDb.from("app_settings")
    .select("chatbot_admin_sources,chatbot_member_sources").eq("id", 1).single());
  await assertDb(qualityDb.rpc("publish_chatbot_document", {
    p_actor: superAdminId,
    p_name: sourceName,
    p_markdown: markdown,
    p_hash: createHash("sha256").update(markdown).digest("hex"),
    p_model: "gemini-embedding-001",
    p_rows: [{
      title: "現行用テスト", content: "動作確認用の会費情報です。", category: "試験",
      keywords: ["会費"], source_section: "1:現行用テスト", embedding: Array(768).fill(0.1),
    }],
    p_expected_version: 0,
  }));

  try {
    await assertDb(qualityDb.from("app_settings").update({
      chatbot_admin_sources: [...previous!.chatbot_admin_sources, sourceName],
      chatbot_member_sources: [...previous!.chatbot_member_sources, sourceName],
    }).eq("id", 1));
    await loginAs(page, "Owner");
    await page.goto("/admin/chatbot");
    const card = page.locator(".knowledge-source-card").filter({ hasText: sourceName.trim() });
    const remove = card.getByRole("button", { name: "削除", exact: true });
    const confirmation = page.getByRole("dialog", { name: "操作の確認" });
    await remove.click();
    await expect(confirmation.getByRole("button", { name: "キャンセル" })).toBeFocused();
    await confirmation.getByRole("button", { name: "キャンセル" }).click();
    await expect(card).toBeVisible();
    await remove.click();
    await confirmation.getByRole("button", { name: "削除", exact: true }).click();
    await expect(page.getByText("Markdownと回答データを削除しました。")).toBeVisible();
    await expect(card).toHaveCount(0);
    const [documents, chunks, settings] = await Promise.all([
      assertDb(qualityDb.from("chatbot_documents").select("id").eq("source_name", sourceName)),
      assertDb(qualityDb.from("chatbot_knowledge").select("id").eq("source_name", sourceName)),
      assertDb(qualityDb.from("app_settings").select("chatbot_admin_sources,chatbot_member_sources")
        .eq("id", 1).single()),
    ]);
    expect(documents.data).toEqual([]);
    expect(chunks.data).toEqual([]);
    expect(settings.data).toEqual(previous);
  } finally {
    const remaining = await assertDb(qualityDb.from("chatbot_documents").select("id")
      .eq("source_name", sourceName).maybeSingle());
    if (remaining.data) {
      await assertDb(qualityDb.rpc("delete_chatbot_document", { p_actor: superAdminId, p_name: sourceName }));
    }
    await assertDb(qualityDb.from("app_settings").update(previous!).eq("id", 1));
  }
});
