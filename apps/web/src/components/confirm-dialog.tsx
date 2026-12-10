"use client";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { btn } from "./ui";

/**
 * Asks before a destructive action. A modal <dialog>: the browser keeps focus inside it, closes it
 * on Escape and returns focus to where it was. Cancel comes first, so it has the focus on open.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "Delete",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={children ? bodyId : undefined}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-6 text-left shadow-lifted ring-1 ring-slate-200 backdrop:bg-slate-900/40"
      // Escape closes the dialog while it is still meant to be open: that is a Cancel.
      onClose={() => {
        if (open) onCancel();
      }}
    >
      <h2 id={titleId} className="text-base font-semibold wrap-anywhere text-slate-900">
        {title}
      </h2>
      {children && (
        <p id={bodyId} className="mt-2 text-[13px] leading-relaxed text-slate-600">
          {children}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className={btn("secondary", "sm")} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={btn("danger", "sm")} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
