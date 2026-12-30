"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReservationResult } from "@/app/server-actions/member-actions";
import { ConfirmationDialog } from "./confirmation-dialog";

type ReservationError = ReservationResult["error"] | "unavailable";

function errorMessage(error: ReservationError) {
  switch (error) {
    case "unavailable":
      return "一時的に予約を更新できません。時間をおいてお試しください。";
    case "full":
      return "申し訳ございません。定員がいっぱいになりました。";
    case "cancel-deadline":
      return "開始2時間前を過ぎた予定は、画面からキャンセルできません。";
    default:
      return "予約を更新できませんでした。もう一度お試しください。";
  }
}

export function ReservationForm({
  eventId,
  title,
  booked,
  full,
}: {
  eventId: string;
  title: string;
  booked: boolean;
  full: boolean;
}) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [isBooked, setIsBooked] = useState(booked);
  const [error, setError] = useState<ReservationError>();
  useEffect(() => setReady(true), []);
  useEffect(() => setIsBooked(booked), [booked]);
  function requestConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending && (isBooked || !full)) setConfirming(true);
  }
  async function submit() {
    setError(undefined);
    setPending(true);
    try {
      const response = await fetch("/api/reservations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ eventId, operation: isBooked ? "cancel" : "reserve" }),
      });
      if (response.status === 503) {
        setError("unavailable");
        return;
      }
      const result = (await response.json()) as ReservationResult;
      if (!response.ok || result.error) setError(result.error ?? "reservation");
      else {
        setIsBooked((current) => !current);
        router.refresh();
      }
    } catch {
      setError("reservation");
    } finally {
      setPending(false);
    }
  }
  return (
    <form onSubmit={requestConfirmation}>
      <input type="hidden" name="event_id" value={eventId} />
      <button
        type="submit"
        className={isBooked ? "booked" : "reserve"}
        disabled={!ready || pending || (!isBooked && full)}
        aria-busy={pending}
        aria-haspopup="dialog"
      >
        {pending ? "処理中…" : isBooked ? "予約済み" : full ? "満員" : "予約する"}
      </button>
      {error && (
        <small className="form-error" role="alert">
          {errorMessage(error)}
        </small>
      )}
      {confirming && (
        <ConfirmationDialog
          message={isBooked ? `「${title}」の予約をキャンセルしますか？` : `「${title}」に参加予約しますか？`}
          confirmLabel={isBooked ? "予約を取り消す" : "予約を確定"}
          danger={isBooked}
          onClose={() => setConfirming(false)}
          onConfirm={() => void submit()}
        />
      )}
    </form>
  );
}
