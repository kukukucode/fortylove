import { beforeEach, expect, it, vi } from "vitest";
import { uploadAvatar } from "./avatar-service";

const db = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db }));

beforeEach(() => db.mockClear());

it("申告MIMEと実際のバイナリ形式が違う画像はStorageに送らない", async () => {
  const file = new File(["GIF89a"], "avatar.png", { type: "image/png" });
  expect(await uploadAvatar("test-user", file)).toEqual({ error: "avatar-type" });
  expect(db).not.toHaveBeenCalled();
});

it("WebP署名のあるブラウザ変換済み画像は既存のStorageへ送る", async () => {
  const upload = vi.fn().mockResolvedValue({ error: null });
  db.mockReturnValue({
    storage: {
      getBucket: vi.fn().mockResolvedValue({ data: {} }),
      from: vi.fn().mockReturnValue({
        upload,
        getPublicUrl: () => ({ data: { publicUrl: "https://files.test/avatar.webp" } }),
      }),
    },
  });
  const file = new File(["RIFF0000WEBP"], "avatar.webp", { type: "image/webp" });
  expect(await uploadAvatar("test-user", file)).toEqual({ avatarUrl: "https://files.test/avatar.webp" });
  expect(upload).toHaveBeenCalledWith(expect.stringMatching(/^test-user\/avatar-\d+\.webp$/), file, expect.objectContaining({
    contentType: "image/webp",
  }));
});
