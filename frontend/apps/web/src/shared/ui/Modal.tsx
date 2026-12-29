import { useEffect, useId, useRef, type ReactNode } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  busy?: boolean;
}

export function Modal({ open, onClose, title, children, footer, wide, busy }: ModalProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => Array.from(element.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )).filter(node => node.getClientRects().length > 0);
    element.focus();
    function keyboard(event: KeyboardEvent) {
      const openDialogs = document.querySelectorAll(".mov.open [role=dialog]");
      if (openDialogs[openDialogs.length - 1] !== element) return;
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== "Tab") return;
      const controls = focusable();
      const first = controls[0]; const last = controls[controls.length - 1];
      if (!first || !last) { event.preventDefault(); element.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === element)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !element.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    }
    document.addEventListener("keydown", keyboard);
    return () => { document.removeEventListener("keydown", keyboard); if (previous?.isConnected) previous.focus(); };
  }, [open]);
  return (
    <div className={`mov ${open ? "open" : ""}`} aria-hidden={!open}>
      <div ref={dialog} className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal={open || undefined} aria-labelledby={titleId} tabIndex={-1}>
        <div className="mh">
          <div className="mt" id={titleId}>{title}</div>
          <button type="button" className="mc" onClick={onClose} disabled={busy} aria-label="إغلاق">✕</button>
        </div>
        <div className="mb" aria-busy={busy || undefined}>{busy === undefined ? children : <fieldset className="modal-fields" disabled={busy}>{children}</fieldset>}</div>
        {footer && <div className="mf">{footer}</div>}
      </div>
    </div>
  );
}
