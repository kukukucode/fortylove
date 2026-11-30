import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  download: vi.fn(),
  move: vi.fn(),
  from: vi.fn(),
  upsert: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: () => ({ from: mocks.from, storage: { from: () => mocks } }),
}));
import { attachUploadedEventDocument } from "./event-documents";

const eventId = "71000000-0000-4000-8000-000000000001";
const actorId = "70000000-0000-4000-8000-000000000002";
const path = `uploads/${actorId}/71000000-0000-4000-8000-000000000002.pdf`;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.info.mockResolvedValue({ data: { contentType: "application/pdf", size: 45 } });
  mocks.move.mockResolvedValue({});
  mocks.upsert.mockResolvedValue({});
  mocks.from.mockReturnValue({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
    upsert: mocks.upsert,
  });
});

function uploadContent(...chunks: string[]) {
  const encoder = new TextEncoder();
  mocks.download.mockReturnValue({
    asStream: async () => ({
      data: new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      }),
    }),
  });
}

it("PDFヘッダーをストリームの複数チャンクから確認してから添付する", async () => {
  uploadContent("%PD", "F-1.7\n");
  await expect(attachUploadedEventDocument(eventId, actorId, path, "案内.pdf")).resolves.toBeNull();
  expect(mocks.move).toHaveBeenCalledWith(path, expect.stringMatching(/^events\//));
  expect(mocks.upsert).toHaveBeenCalledTimes(1);
});

it("MIMEがPDFでもヘッダーが異なるファイルは既存資料を変更しない", async () => {
  uploadContent("普通の文章です");
  await expect(attachUploadedEventDocument(eventId, actorId, path, "案内.pdf")).resolves.toBe("type");
  expect(mocks.move).not.toHaveBeenCalled();
  expect(mocks.from).not.toHaveBeenCalled();
});
