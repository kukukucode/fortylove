import type { MemberEventItem } from "@/components/member-event-browser";
import { db } from "@/lib/db";

export async function loadReservableEvents(userId: string): Promise<MemberEventItem[]> {
  const client = db();
  const [{ data: events }, { data: reservations }] = await Promise.all([
    client.from("events")
      .select("id,title,starts_at,ends_at,location,capacity,description,event_type,reservations(status),event_documents(file_path,file_name)")
      .gte("ends_at", new Date().toISOString())
      .eq("reservations.status", "reserved")
      .order("starts_at"),
    client.from("reservations").select("event_id,status").eq("user_id", userId),
  ]);

  const documents = new Map<string, { eventId: string; fileName: string }>();
  for (const event of events ?? []) {
    const relation = event.event_documents;
    const document = Array.isArray(relation) ? relation[0] : relation;
    if (document) documents.set(document.file_path, { eventId: event.id, fileName: document.file_name });
  }
  const documentByEvent = new Map<string, { url: string; fileName: string }>();
  if (documents.size) {
    const { data: signedDocuments } = await client.storage
      .from("event-documents")
      .createSignedUrls([...documents.keys()], 3600);
    signedDocuments?.forEach((signed) => {
      const document = signed.path ? documents.get(signed.path) : undefined;
      if (document && signed.signedUrl) {
        documentByEvent.set(document.eventId, { url: signed.signedUrl, fileName: document.fileName });
      }
    });
  }

  const status = new Map(reservations?.map((reservation) => [reservation.event_id, reservation.status]));
  return (events ?? []).map((event) => ({
    id: event.id,
    title: event.title,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    location: event.location,
    capacity: event.capacity,
    reservedCount: event.reservations.filter((reservation: { status: string }) => reservation.status === "reserved").length,
    description: event.description,
    eventType: event.event_type === "event" ? "event" : "tennis",
    booked: status.get(event.id) === "reserved",
    document: documentByEvent.get(event.id),
  }));
}
