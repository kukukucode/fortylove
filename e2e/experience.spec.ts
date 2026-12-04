import AxeBuilder from "@axe-core/playwright";
import { createHmac } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";

async function useExperienceSession(context: BrowserContext, id: string) {
  const payload = Buffer.from(
    JSON.stringify({ id, session_version: 1, exp: Date.now() + 3600000 }),
  ).toString("base64url");
  const signature = createHmac("sha256", "experience-test-only-secret-with-32-characters")
    .update(payload)
    .digest("base64url");
  await context.addCookies([
    { name: "courtside_session", value: `${payload}.${signature}`, domain: "127.0.0.1", path: "/" },
  ]);
}

test.beforeEach(async ({ context }) => {
  await useExperienceSession(context, "20000000-0000-4000-8000-000000000001");
});

test("表示テーマは端末設定に追従し、手動選択は会員・管理者画面でも保持する", async ({
  context,
  page,
}, testInfo) => {
  test.slow();
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  // Inspect the server HTML independently of when Next.js reveals streamed content.
  const response = await page.request.get("/login");
  await expect(response).toBeOK();
  const initialHtml = await response.text();
  await page.goto("/login");
  const picker = page.getByRole("combobox", { name: "表示テーマ" });
  const startsDisabled = await page.evaluate((html) => {
    const markup = new DOMParser().parseFromString(html, "text/html");
    return markup.querySelector<HTMLSelectElement>('select[aria-label="表示テーマ"]')?.disabled;
  }, initialHtml);
  expect(startsDisabled).toBe(true);
  await expect(picker).toBeEnabled();
  const loginPanel = page.locator(".auth-panel");
  await expect(picker).toHaveValue("system");
  await expect(loginPanel).toHaveCSS("background-color", "rgb(27, 36, 51)");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(loginPanel).toHaveCSS("background-color", "rgb(255, 255, 255)");

  await picker.selectOption("dark");
  await expect(loginPanel).toHaveCSS("background-color", "rgb(27, 36, 51)");
  await page.reload();
  await expect(picker).toHaveValue("dark");
  await expect(loginPanel).toHaveCSS("background-color", "rgb(27, 36, 51)");
  const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
  expect(violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("dark-login.png") });

  await useExperienceSession(context, "20000000-0000-4000-8000-000000000002");
  await page.goto("/home");
  await expect(picker).toHaveValue("dark");
  await expect(page.locator(".welcome")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(17, 23, 34)");
  await page.screenshot({ path: testInfo.outputPath("dark-home.png") });
  await page.goto("/events");
  await page.locator(".event-gallery-card").first().click();
  await expect(page.locator(".event-detail")).toHaveCSS("background-color", "rgb(27, 36, 51)");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "チャットを開く" }).click();
  await expect(page.locator(".chatbot-preview")).toHaveCSS("background-color", "rgb(27, 36, 51)");
  await page.screenshot({ path: testInfo.outputPath("dark-chat.png") });

  await useExperienceSession(context, "20000000-0000-4000-8000-000000000001");
  await page.goto("/admin/faqs");
  await expect(picker).toHaveValue("dark");
  await expect(page.locator(".faq-admin-card").first()).toHaveCSS("background-color", "rgb(27, 36, 51)");
  await page.screenshot({ path: testInfo.outputPath("dark-admin.png") });

  await page.emulateMedia({ colorScheme: "dark" });
  await picker.selectOption("light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(247, 248, 252)");
  await picker.selectOption("system");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(17, 23, 34)");
  await page.reload();
  await expect(picker).toHaveValue("system");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
});

test("super_adminの常設チャットで選択肢・追従・入力消去・会話保持", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  const { promise: answerReady, resolve: releaseAnswer } = Promise.withResolvers<void>();
  await page.route("**/api/chatbot/preview", async (route) => {
    const body = route.request().postDataJSON();
    if (!body.choiceId) await answerReady;
    await route.fulfill({
      json: body.choiceId
        ? { answer: "選択された回答です。" }
        : {
            answer: "どれについて知りたいですか？",
            source: "内部ファイル",
            choices: [
              {
                id: "10000000-0000-4000-8000-000000000001",
                label: "1",
                title:
                  "非常に長い候補タイトルでも画面からはみ出さずに選択できることを確認する質問です",
              },
              { id: "10000000-0000-4000-8000-000000000002", label: "2", title: "参加条件について" },
              { id: "10000000-0000-4000-8000-000000000003", label: "3", title: "活動日について" },
            ],
          },
    });
  });
  await page.goto("/admin/faqs");
  await page.getByRole("button", { name: "チャットを開く" }).click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("textbox", { name: "質問", exact: true });
  await expect(input).toHaveCSS("height", "46px");
  await input.fill("長い質問の入力欄を確認します。".repeat(15));
  await expect.poll(async () => (await input.boundingBox())!.height).toBeGreaterThan(46);
  await expect.poll(async () => (await input.boundingBox())!.height).toBeLessThanOrEqual(100);
  await input.fill("質問です");
  await expect(input).toHaveCSS("height", "46px");
  const pending = dialog.locator(".chatbot-pending");
  const dots = pending.locator(".loading-dots i");
  try {
    await dialog.getByRole("button", { name: "送信", exact: true }).click();
    await expect(input).toHaveValue("");
    await expect(pending).toHaveText("回答を確認しています…");
    await expect(dots).toHaveCount(3);
    await expect(dots.first()).toHaveCSS("animation-name", "loading-dot");
    await expect(dots.first()).toHaveCSS("background-color", "rgb(51, 78, 172)");
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await expect(pending).toBeVisible();
    await expect(dots.first()).toHaveCSS("animation-name", "none");
    await expect(dots.first()).toHaveCSS("background-color", "rgb(168, 188, 255)");
  } finally {
    releaseAnswer();
  }
  await expect(pending).toHaveCount(0);
  await page.emulateMedia({ colorScheme: null, reducedMotion: null });
  const choice = dialog.getByRole("button", { name: /非常に長い候補/ });
  await expect(choice).toBeVisible();
  const other = dialog.getByRole("button", { name: /4.*その他/ });
  await expect(other).toBeVisible();
  const box = await choice.boundingBox(),
    bounds = await dialog.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
  const otherBox = await other.boundingBox();
  expect(otherBox!.x + otherBox!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
  await choice.click();
  await expect(dialog.getByText("選択された回答です。")).toBeVisible();
  await expect
    .poll(() =>
      dialog
        .locator(".chatbot-messages")
        .evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop),
    )
    .toBeLessThan(3);
  await dialog.getByRole("button", { name: "チャットを閉じる" }).click();
  await page.getByRole("button", { name: "チャットを開く" }).click();
  await expect(dialog.getByText("選択された回答です。")).toBeVisible();
  await dialog.getByRole("button", { name: "管理者", exact: true }).click();
  await expect(dialog.getByText("選択された回答です。")).not.toBeVisible();
  await dialog.getByRole("button", { name: "一般ユーザー", exact: true }).click();
  await expect(dialog.getByText("選択された回答です。")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("chatbot.png") });
  await page.mouse.click(2, 2);
  await expect(dialog).not.toBeVisible();
});

test("FAQの持ち手ドラッグ・横スワイプは削除や保存を即実行しない", async ({
  page,
  context,
}, testInfo) => {
  await page.goto("/admin/faqs");
  const cards = page.locator(".faq-admin-card");
  const firstId = await cards.first().getAttribute("data-faq-id");
  let mutations = 0;
  page.on("request", (req) => {
    if (req.method() === "POST") mutations++;
  });
  await cards.first().scrollIntoViewIfNeeded();
  const from = await cards.first().locator(".faq-drag-handle").boundingBox();
  const to = await cards.nth(1).locator(".faq-row-tools").boundingBox();
  if (testInfo.project.name === "mobile") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: from!.x + 16, y: from!.y + 16 }],
    });
    await page.waitForTimeout(400);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from!.x + 16, y: to!.y + 16 }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const summary = cards.first().locator("summary");
    await summary.scrollIntoViewIfNeeded();
    const box = await summary.boundingBox();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box!.x + box!.width - 25, y: box!.y + 20 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: box!.x + 25, y: box!.y + 20 }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(cards.first().getByRole("button", { name: "削除", exact: true })).toBeVisible();
  } else {
    await page.mouse.move(from!.x + 16, from!.y + 16);
    await page.mouse.down();
    await page.mouse.move(from!.x + 16, to!.y + 16, { steps: 8 });
    await page.mouse.up();
  }
  await expect(cards.first()).not.toHaveAttribute("data-faq-id", firstId!);
  await cards.first().getByRole("button", { name: "削除", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: "操作の確認" });
  await expect(confirmation.getByText("削除してよいですか？", { exact: true })).toBeVisible();
  await confirmation.getByRole("button", { name: "キャンセル" }).click();
  await expect(confirmation).toBeHidden();
  expect(mutations).toBe(0);
});

test("スマホの管理メニューは本文を押し下げずに全画面で開く", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "モバイル表示専用の確認");
  await page.goto("/admin/events");
  const trigger = page.getByRole("button", { name: "メニュー", exact: true });
  const triggerBox = (await trigger.boundingBox())!;
  const content = page.locator(".admin-main");
  const contentY = (await content.boundingBox())!.y;
  await trigger.click();

  const menu = page.getByRole("dialog", { name: "管理メニュー" });
  await expect(menu).toBeVisible();
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const bounds = (await menu.boundingBox())!;
  expect(bounds).toMatchObject({ x: 0, y: 0, width: size.width, height: size.height });
  expect((await content.boundingBox())!.y).toBe(contentY);
  const close = menu.getByRole("button", { name: "メニューを閉じる" });
  await expect(close).toBeFocused();
  expect(await close.boundingBox()).toEqual(triggerBox);
  await page.keyboard.press("Escape");
  await expect(menu).not.toBeVisible();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menu.getByRole("link", { name: "FAQ管理" }).click();
  await expect(page).toHaveURL(/\/admin\/faqs$/);
  await expect(menu).not.toBeVisible();
});

test("一般利用画面は内部情報を隠し、一般回答は押下後のみ", async ({ page, context }) => {
  const payload = Buffer.from(
    JSON.stringify({
      id: "20000000-0000-4000-8000-000000000002",
      session_version: 1,
      exp: Date.now() + 3600000,
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", "experience-test-only-secret-with-32-characters")
    .update(payload)
    .digest("base64url");
  await context.addCookies([
    { name: "courtside_session", value: `${payload}.${signature}`, domain: "127.0.0.1", path: "/" },
  ]);
  let calls = 0;
  await page.route("**/api/chatbot/preview", async (route) => {
    calls++;
    await route.fulfill({
      json:
        calls === 1
          ? {
              answer: "資料には記載がありません。",
              source: "非表示の内部ファイル",
              generalTicket: "test-only-ticket",
            }
          : { answer: "Fortyloveの公式回答ではありません。一般的な参考情報です。" },
    });
  });
  await page.goto("/home");
  await page.getByRole("button", { name: "チャットを開く" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "質問", exact: true }).fill("テニスのルール");
  await dialog.getByRole("button", { name: "送信" }).click();
  const button = dialog.getByRole("button", { name: /一般的な回答を見る/ });
  await expect(button).toBeVisible();
  expect(calls).toBe(1);
  await expect(dialog.getByText("非表示の内部ファイル", { exact: false })).not.toBeVisible();
  await button.click();
  await expect(dialog.getByText(/公式回答ではありません/)).toBeVisible();
  expect(calls).toBe(2);
  await dialog.getByText("利用について", { exact: true }).click();
  await expect(dialog.getByText(/外部AIサービスを利用する場合/)).toBeVisible();
});

test("一般回答はその他の次の番号をタップまたは入力して選べる", async ({ page }) => {
  const question = "ボールの表面はなぜ毛羽立つの？";
  const generalRequests: unknown[] = [];
  await page.route("**/api/chatbot/preview", async (route) => {
    const body = route.request().postDataJSON();
    if (body.generalTicket) {
      generalRequests.push(body);
      await route.fulfill({ json: { answer: "フェルトが飛び方に影響します。" } });
      return;
    }
    await route.fulfill({ json: {
      answer: "質問に近い内容があります。",
      choices: [
        { id: "00000000-0000-4000-8000-000000000001", label: "1", title: "ボール代" },
        { id: "00000000-0000-4000-8000-000000000002", label: "2", title: "ボールの持参" },
      ],
      generalTicket: "test-only-ticket",
    } });
  });
  await page.goto("/admin/faqs");
  await page.getByRole("button", { name: "チャットを開く" }).click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("textbox", { name: "質問", exact: true });
  const answers = dialog.getByText("フェルトが飛び方に影響します。", { exact: true });
  const general = dialog.getByRole("button", { name: "4. 一般的な回答", exact: true });

  for (const method of ["button", "number"]) {
    await input.fill(question);
    await input.press("Enter");
    await expect(dialog.getByRole("button", { name: "3. その他", exact: true })).toBeVisible();
    await expect(general).toBeVisible();
    await expect(input).toHaveAttribute("placeholder", /1〜4/);
    if (method === "button") {
      await general.click();
    } else {
      await input.fill("４");
      await input.press("Enter");
    }
    await expect(answers).toHaveCount(method === "button" ? 1 : 2);
    await expect(general).toHaveCount(0);
  }
  expect(generalRequests).toEqual([
    expect.objectContaining({ message: question, generalTicket: "test-only-ticket" }),
    expect.objectContaining({ message: question, generalTicket: "test-only-ticket" }),
  ]);
});

test("画面遷移中は進行表示が出て完了後に消える", async ({ page, context }) => {
  await useExperienceSession(context, "20000000-0000-4000-8000-000000000002");
  await page.goto("/home");
  await page.route("**/faq?*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  await page
    .getByRole("navigation", { name: "会員メニュー" })
    .getByRole("link", { name: "FAQ" })
    .click();
  await expect(page.locator(".navigation-progress, .page-loading").first()).toBeVisible();
  // This test deliberately delays RSC requests; timing SLOs are checked separately.
  await expect(page.getByRole("heading", { name: "よくある質問" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator(".navigation-progress")).toHaveCount(0);
});

test("FAQを折りたたみ、並び順は確定時だけ保存する", async ({ page }, testInfo) => {
  await page.goto("/admin/faqs");
  await expect(page.locator(".faq-admin-card textarea").first()).not.toBeVisible();
  let saves = 0;
  page.on("request", (req) => {
    if (req.method() === "POST" && req.headers()["next-action"]) saves++;
  });
  const firstQuestion = await page.locator(".faq-swipe-target").first().innerText();
  await page.getByRole("button", { name: `${firstQuestion}を下へ`, exact: true }).click();
  expect(saves).toBe(0);
  await page.getByRole("button", { name: "変更を確定", exact: true }).click();
  await expect(page.getByText("並び順を保存しました。")).toBeVisible();
  expect(saves).toBe(1);
  await page.locator(".faq-swipe-target").first().click();
  await expect(page.locator(".faq-admin-card textarea").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("faq.png"), fullPage: true });
});

test("取り込み前に1001件超過を表示し送信しない", async ({ page }) => {
  await page.goto("/admin/chatbot");
  const content = Array.from({ length: 1001 }, (_, i) => `## 質問${i}\n回答です。`).join("\n");
  const input = page.locator(".import-drop input");
  await expect(input).toBeEnabled();
  await expect(input).toHaveCSS("clip", "rect(0px, 0px, 0px, 0px)");
  const [fileChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByText("ファイルを選択、またはここへドロップ", { exact: true }).click(),
  ]);
  await fileChooser.setFiles({
    name: "limit.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(content),
  });
  await expect(page.getByText(/1000件の上限を超えています/)).toBeVisible();
  await expect(page.getByRole("button", { name: "確認して反映" })).toHaveCount(0);
});

test("Markdownは変更確認後だけ反映し、サーバー失敗時は旧データ維持を表示する", async ({ page }) => {
  let publishes = 0;
  await page.route("**/api/admin/chatbot/import", (route) => {
    publishes++;
    return route.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          name: "review.md",
          state: "エラー",
          error: "保存できませんでした。旧データは維持されています。",
        }) + "\n",
    });
  });
  await page.goto("/admin/chatbot");
  await expect(page.locator(".import-drop input")).toBeEnabled();
  const publish = page.getByRole("button", { name: "確認して反映" });
  await expect(publish).toHaveCount(0);
  await page.locator(".import-drop input").setInputFiles({
    name: "review.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("## 会費の案内\n3000円です。"),
  });
  await expect(page.getByText(/＋ 3000円です/)).toBeVisible();
  expect(publishes).toBe(0);
  await publish.click();
  await expect(page.getByText("保存できませんでした。旧データは維持されています。")).toBeVisible();
  await expect(page.getByRole("button", { name: "反映を再試行" })).toBeVisible();
  expect(publishes).toBe(1);
});

test("既存Markdownの更新では手元の名前が違っても同じ参照元を差し替える", async ({ page }) => {
  let submitted: string | null = null;
  await page.route("**/api/admin/chatbot/import", async (route) => {
    submitted = route.request().postData();
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({ name: "member.md", state: "完了", count: 1 }) + "\n",
    });
  });
  await page.goto("/admin/chatbot");
  const source = page.locator(".knowledge-source-card").filter({ hasText: "member.md" });
  const history = source.getByRole("button", { name: "原本・版履歴を確認" });
  await expect(history).toBeVisible();
  const sourceBounds = await source.boundingBox();
  const historyBounds = await history.boundingBox();
  expect(historyBounds!.x + historyBounds!.width).toBeLessThanOrEqual(sourceBounds!.x + sourceBounds!.width);
  const update = source.getByRole("button", { name: "member.mdを更新" });
  await update.click();
  const dialog = page.getByRole("dialog", { name: "Markdownを更新" });
  await expect(dialog.getByText("member.md", { exact: true })).toBeVisible();
  const input = dialog.locator("input[type=file]");
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: "revision.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("## 会費の案内\n3500円です。"),
  });
  await expect(dialog.getByText("revision.md", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/現在の版：3 → 新しい版：4/)).toBeVisible();
  await expect(dialog.getByText(/− 3000円です/)).toBeVisible();
  await expect(dialog.getByText(/＋ 3500円です/)).toBeVisible();
  const publish = dialog.getByRole("button", { name: "確認して反映" });
  await expect(publish).toBeEnabled();
  expect(submitted).toBeNull();
  await publish.click();
  await expect(dialog.getByRole("status")).toHaveText("「member.md」を更新しました。");
  expect(submitted).toContain('filename="member.md"');
  expect(submitted).toContain('"expectedVersion":3');
  expect(submitted).toContain('"documentId":"10000000-0000-4000-8000-000000000020"');
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(update).toBeFocused();
});

test("会話の続きは同じ対象の質問だけを送信する", async ({ page }) => {
  const bodies: Array<{ message: string; history: string[]; audience?: string }> = [];
  await page.route("**/api/chatbot/preview", async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ json: { answer: "回答しました。" } });
  });
  await page.goto("/admin/chatbot");
  const preview = page.locator(".chatbot-preview").first();
  const input = preview.getByRole("textbox", { name: "質問", exact: true });
  await input.fill("次の練習はいつ");
  await preview.getByRole("button", { name: "送信", exact: true }).click();
  await expect(preview.getByText("回答しました。", { exact: true })).toBeVisible();
  await input.fill("それはどこ");
  await preview.getByRole("button", { name: "送信", exact: true }).click();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1].history).toEqual(["次の練習はいつ"]);
  await expect(preview.getByRole("button", { name: "管理者", exact: true })).toBeEnabled();
  await preview.getByRole("button", { name: "管理者", exact: true }).click();
  await input.fill("管理の質問");
  await preview.getByRole("button", { name: "送信", exact: true }).click();
  await expect.poll(() => bodies.length).toBe(3);
  expect(bodies[2].history).toEqual([]);
});

test("受付停止は新規登録のみ・FAQを会員ナビから開ける", async ({ page, context }, testInfo) => {
  await useExperienceSession(context, "20000000-0000-4000-8000-000000000002");
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "今年度の新歓は終了しました！" })).toBeVisible();
  await expect(page.locator("#registration-form")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("registration-closed.png") });
  await page.goto("/home");
  await expect(page.getByRole("heading", { name: "次の参加予定" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "会員メニュー" })
    .getByRole("link", { name: "FAQ" })
    .click();
  await expect(page.getByRole("heading", { name: "よくある質問" })).toBeVisible();
  const categoryBox = await page.locator(".faq-category").last().boundingBox();
  const questionBox = await page.locator(".faq-question-panel").boundingBox();
  expect(questionBox!.y).toBeGreaterThanOrEqual(categoryBox!.y + categoryBox!.height);
});

test("会員ホーム・イベントナビ・イベント詳細を表示できる", async ({ page, context }, testInfo) => {
  await useExperienceSession(context, "20000000-0000-4000-8000-000000000002");
  await page.goto("/home");
  await expect(page.getByRole("heading", { name: "次の参加予定" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("member-home.png"), fullPage: true });
  await page
    .getByRole("navigation", { name: "会員メニュー" })
    .getByRole("link", { name: "イベント" })
    .click();
  await expect(page).toHaveURL(/\/events(?:#|$)/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "イベント一覧" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator(".event-gallery-card")).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath("events.png"), fullPage: true });
  await page.locator(".event-gallery-card").first().click();
  await expect(page.getByRole("dialog", { name: /初心者歓迎 テニス練習会/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("event-detail.png"), fullPage: true });
});

test("プロフィールメニューはデスクトップの会員ナビと重ならない", async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "モバイルでは下部ナビを使用するため");
  await useExperienceSession(context, "20000000-0000-4000-8000-000000000002");
  await page.goto("/faq");
  await page.locator(".user-menu > summary").click();
  const menu = page.locator(".user-menu-panel");
  const tabs = page.locator(".member-tabs");
  await expect(menu).toBeVisible();
  const menuBox = await menu.boundingBox();
  const tabsBox = await tabs.boundingBox();
  expect(menuBox!.y).toBeGreaterThanOrEqual(tabsBox!.y + tabsBox!.height);
});

test("スマホのプロフィールメニューをプロフィールアイコンより前面に表示する", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "モバイル表示専用の確認");
  await useExperienceSession(page.context(), "20000000-0000-4000-8000-000000000002");
  await page.goto("/profile");
  await page.locator(".user-menu > summary").click();
  const menu = page.locator(".user-menu-panel");
  const logout = menu.getByRole("button", { name: "ログアウト" });
  await expect(logout).toBeVisible();
  await expect(logout).toContainText("ログアウト");
  const menuBox = await menu.boundingBox();
  const avatarBox = await page.locator(".profile-avatar").boundingBox();
  const overlap = {
    left: Math.max(menuBox!.x, avatarBox!.x),
    right: Math.min(menuBox!.x + menuBox!.width, avatarBox!.x + avatarBox!.width),
    top: Math.max(menuBox!.y, avatarBox!.y),
    bottom: Math.min(menuBox!.y + menuBox!.height, avatarBox!.y + avatarBox!.height),
  };
  expect(overlap.right).toBeGreaterThan(overlap.left);
  expect(overlap.bottom).toBeGreaterThan(overlap.top);
  const menuIsOnTop = await page.evaluate(
    ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".user-menu-panel")),
    {
      x: (overlap.left + overlap.right) / 2,
      y: (overlap.top + overlap.bottom) / 2,
    },
  );
  expect(menuIsOnTop).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("mobile-user-menu.png") });
});

test("プロフィールの所属情報を中央揃えの段落で表示する", async ({ page, context }) => {
  await useExperienceSession(context, "20000000-0000-4000-8000-000000000002");
  await page.goto("/profile");
  const affiliation = page.locator(".profile-affiliation");
  await expect(affiliation.getByText("早稲田大学", { exact: true })).toBeVisible();
  await expect(affiliation.getByText("法学部", { exact: true })).toBeVisible();
  await expect(affiliation.locator("p")).toHaveCount(3);
  await expect(affiliation).toHaveCSS("text-align", "center");
});

test("adminにはプロフィールを表示せず未入力memberはプロフィールを作成できる", async ({
  page,
  context,
}) => {
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: "プロフィール編集" })).toHaveCount(0);
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/admin$/);

  await useExperienceSession(context, "20000000-0000-4000-8000-000000000003");
  await page.goto("/profile");
  await expect(page.getByText("プロフィールを作成しましょう")).toBeVisible();
  await expect(page.getByRole("button", { name: "プロフィールを作成" })).toBeVisible();
  await expect(page.locator('select[name="grade"]')).toHaveValue("");
});

test("super_adminは管理画面からイベント参加ページを開ける", async ({ page }, testInfo) => {
  await page.goto("/admin/participation");
  await expect(page.getByRole("heading", { name: "イベントに参加" })).toBeVisible();
  await expect(page.locator(".event-gallery-card")).toHaveCount(3);
  await page.locator(".event-gallery-card").first().click();
  await expect(page.getByRole("dialog", { name: /初心者歓迎 テニス練習会/ })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("super-admin-participation.png"),
    fullPage: true,
  });
});

test("スマホのイベント管理で日時入力が枠内に収まる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "モバイル表示専用の確認");
  await page.goto("/admin/events");
  await page.locator(".create-panel > summary").click();
  for (const name of ["starts_at", "ends_at"]) {
    const input = page.locator(`input[name="${name}"]`).first();
    const inputBox = await input.boundingBox();
    const labelBox = await input.locator("xpath=..").boundingBox();
    expect(inputBox!.x).toBeGreaterThanOrEqual(labelBox!.x - 1);
    expect(inputBox!.x + inputBox!.width).toBeLessThanOrEqual(labelBox!.x + labelBox!.width + 1);
  }

  const lastActions = page.locator(".admin-event-actions").last();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const editBox = await lastActions.getByRole("button", { name: "編集" }).boundingBox();
  const deleteBox = await lastActions.getByRole("button", { name: "削除" }).boundingBox();
  const chatbotBox = await page.getByRole("button", { name: "チャットを開く" }).boundingBox();
  expect(Math.abs(editBox!.width - deleteBox!.width)).toBeLessThanOrEqual(1);
  const overlaps = !(
    deleteBox!.x + deleteBox!.width <= chatbotBox!.x ||
    chatbotBox!.x + chatbotBox!.width <= deleteBox!.x ||
    deleteBox!.y + deleteBox!.height <= chatbotBox!.y ||
    chatbotBox!.y + chatbotBox!.height <= deleteBox!.y
  );
  expect(overlaps).toBe(false);
  await page.screenshot({
    path: testInfo.outputPath("mobile-admin-event-actions.png"),
    fullPage: true,
  });
});
