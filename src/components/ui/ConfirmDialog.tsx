import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export const ConfirmDialog = ({
  open,
  title,
  message,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previousFocus.current?.focus();
    };
  }, [open, onCancel]);

  if (!open) return null;

  return <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" role="presentation">
    <button type="button" aria-label={cancelLabel} className="absolute inset-0 cursor-default bg-black/55" onClick={onCancel} />
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
      className="theme-surface-elevated relative w-full max-w-md rounded-2xl border p-5 shadow-2xl"
      onMouseDown={(event) => event.stopPropagation()}
    >
      <button type="button" onClick={onCancel} className="theme-text-muted absolute right-3 top-3 rounded-lg p-1 hover:theme-text-primary" aria-label={cancelLabel}>
        <X className="h-4 w-4" />
      </button>
      <h2 id="confirm-dialog-title" className="pr-8 text-base font-semibold theme-text-primary">{title}</h2>
      <p id="confirm-dialog-message" className="mt-2 text-sm theme-text-secondary">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button ref={cancelRef} type="button" onClick={onCancel} className="theme-surface-control rounded-lg border px-3 py-2 text-sm">{cancelLabel}</button>
        <button type="button" onClick={onConfirm} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500">{confirmLabel}</button>
      </div>
    </section>
  </div>;
};
