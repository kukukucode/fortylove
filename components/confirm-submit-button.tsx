"use client";

import { useFormStatus } from "react-dom";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ConfirmationDialog } from "./confirmation-dialog";

export function ConfirmSubmitButton({
  message,
  className,
  disabled,
  children,
}: {
  message: string;
  className?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { pending } = useFormStatus();
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  function confirmSubmission(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    setConfirming(true);
  }

  return (
    <>
      <button
        ref={trigger}
        type="submit"
        className={className}
        disabled={disabled || pending}
        aria-busy={pending}
        aria-haspopup="dialog"
        onClick={confirmSubmission}
      >
        {pending ? "処理中…" : children}
      </button>
      {confirming && (
        <ConfirmationDialog
          message={message}
          confirmLabel={typeof children === "string" ? children : "確定する"}
          danger={className?.split(/\s+/).includes("danger")}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            const submitter = trigger.current;
            if (submitter && !submitter.disabled) submitter.form?.requestSubmit(submitter);
          }}
        />
      )}
    </>
  );
}
