import { db } from "@/lib/db";
import { EVENT_DOCUMENT_BUCKET, EVENT_DOCUMENT_MAX_BYTES, isAttachedEventDocumentPath, isOwnedEventDocumentUploadPath, isValidEventDocumentName } from "@/lib/event-document-policy";

export { EVENT_DOCUMENT_BUCKET } from "@/lib/event-document-policy";

const STAGING_TTL_MS = 24 * 60 * 60 * 1000;

async function hasPdfHeader(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const header = new Uint8Array(8);
  try {
    let offset = 0;
    while (offset < header.length) {
      const { done, value } = await reader.read();
      if (done) return false;
      const bytes = value.subarray(0, header.length - offset);
      header.set(bytes, offset);
      offset += bytes.length;
    }
    return /^%PDF-[0-9]\.[0-9]$/.test(new TextDecoder().decode(header));
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

const eventDocumentBucketOptions = {
  public: false,
  fileSizeLimit: EVENT_DOCUMENT_MAX_BYTES,
  allowedMimeTypes: ["application/pdf"],
};

async function ensureEventDocumentBucket(client: ReturnType<typeof db>) {
  const { data: bucket } = await client.storage.getBucket(EVENT_DOCUMENT_BUCKET);
  if (!bucket) {
    const { error } = await client.storage.createBucket(
      EVENT_DOCUMENT_BUCKET,
      eventDocumentBucketOptions,
    );
    return !error;
  }
  // Re-applying identical settings on every upload is a wasted round trip;
  // only update when the stored configuration actually differs.
  const alreadyConfigured =
    bucket.public === false &&
    bucket.file_size_limit === EVENT_DOCUMENT_MAX_BYTES &&
    bucket.allowed_mime_types?.length === 1 &&
    bucket.allowed_mime_types[0] === "application/pdf";
  if (alreadyConfigured) return true;
  const { error } = await client.storage.updateBucket(
    EVENT_DOCUMENT_BUCKET,
    eventDocumentBucketOptions,
  );
  return !error;
}

export async function createEventDocumentUpload(actorId: string) {
  const client = db();
  if (!await ensureEventDocumentBucket(client)) return null;
  const path = `uploads/${actorId}/${crypto.randomUUID()}.pdf`;
  const { data, error } = await client.storage.from(EVENT_DOCUMENT_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return null;
  return { path, signedUrl: data.signedUrl };
}

export async function attachUploadedEventDocument(eventId: string, actorId: string, path: string, fileName: string) {
  if (!isOwnedEventDocumentUploadPath(path, actorId) || !isValidEventDocumentName(fileName)) return "upload";
  const client = db();
  const bucket = client.storage.from(EVENT_DOCUMENT_BUCKET);
  const { data: uploaded, error: infoError } = await bucket.info(path);
  if (infoError || !uploaded || uploaded.contentType !== "application/pdf" || !uploaded.size || uploaded.size > EVENT_DOCUMENT_MAX_BYTES) {
    return uploaded?.size && uploaded.size > EVENT_DOCUMENT_MAX_BYTES ? "size" : "upload";
  }
  try {
    const { data, error } = await bucket.download(path, {}, {
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    }).asStream();
    if (error || !data) return "upload";
    if (!await hasPdfHeader(data)) return "type";
  } catch {
    return "upload";
  }
  const attachedPath = `events/${eventId}/${crypto.randomUUID()}.pdf`;
  if (!isAttachedEventDocumentPath(attachedPath, eventId)) return "upload";
  const { error: moveError } = await bucket.move(path, attachedPath);
  if (moveError) return "upload";

  const { data: existing } = await client.from("event_documents").select("file_path").eq("event_id", eventId).maybeSingle();
  const { error: databaseError } = await client.from("event_documents").upsert({
    event_id: eventId,
    file_path: attachedPath,
    file_name: fileName,
    updated_by: actorId,
    updated_at: new Date().toISOString(),
  }, { onConflict: "event_id" });
  if (databaseError) {
    const { error: cleanupError } = await client.storage.from(EVENT_DOCUMENT_BUCKET).remove([attachedPath]);
    if (cleanupError) console.error("Unattached event document cleanup failed", { path: attachedPath, message: cleanupError.message });
    return "database";
  }
  if (existing?.file_path && existing.file_path !== attachedPath) {
    await client.storage.from(EVENT_DOCUMENT_BUCKET).remove([existing.file_path]);
  }
  return null;
}

export async function cleanupStaleEventDocumentUploads(now = new Date()) {
  const client = db();
  const bucket = client.storage.from(EVENT_DOCUMENT_BUCKET);
  const { data: actorFolders, error: folderError } = await bucket.list("uploads", { limit: 1000 });
  if (folderError) return { removed: 0, errors: 1 };

  const stalePaths: string[] = [];
  let errors = 0;
  const cutoff = now.getTime() - STAGING_TTL_MS;
  const folders = (actorFolders ?? []).filter((folder) => folder.name && !folder.id);
  // List folders in bounded parallel batches instead of one round trip each,
  // preserving folder order in the collected paths.
  for (let index = 0; index < folders.length; index += 10) {
    const batch = await Promise.all(
      folders.slice(index, index + 10).map(async (folder) => {
        const { data: files, error } = await bucket.list(`uploads/${folder.name}`, { limit: 1000 });
        if (error) return { paths: [] as string[], failed: true };
        const paths: string[] = [];
        for (const file of files ?? []) {
          const timestamp = file.created_at ?? file.updated_at;
          const stagingPath = `uploads/${folder.name}/${file.name}`;
          const uploadedAt = timestamp ? new Date(timestamp).getTime() : Number.NaN;
          if (!isOwnedEventDocumentUploadPath(stagingPath, folder.name)
            || !Number.isFinite(uploadedAt)
            || uploadedAt > cutoff) continue;
          paths.push(stagingPath);
        }
        return { paths, failed: false };
      }),
    );
    for (const result of batch) {
      if (result.failed) errors += 1;
      stalePaths.push(...result.paths);
    }
  }

  let removed = 0;
  for (let index = 0; index < stalePaths.length; index += 100) {
    const paths = stalePaths.slice(index, index + 100);
    const { error } = await bucket.remove(paths);
    if (error) errors += 1;
    else removed += paths.length;
  }
  return { removed, errors };
}

export async function removeUploadedEventDocument(path: string, actorId: string) {
  if (!isOwnedEventDocumentUploadPath(path, actorId)) return;
  await db().storage.from(EVENT_DOCUMENT_BUCKET).remove([path]);
}

export async function removeEventDocument(eventId: string) {
  const client = db();
  const { data } = await client.from("event_documents").select("file_path").eq("event_id", eventId).maybeSingle();
  const { error } = await client.from("event_documents").delete().eq("event_id", eventId);
  if (error) return false;
  if (data?.file_path) await client.storage.from(EVENT_DOCUMENT_BUCKET).remove([data.file_path]);
  return true;
}
