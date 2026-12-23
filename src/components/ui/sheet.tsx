"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

const noSubscribe = () => () => {};

type Props = {
  onClose: () => void;
  /** Accessible name of the sheet. */
  label: string;
  header: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  /** Wider, for a panel beside the content (an edit with its preview). */
  wide?: boolean;
};

/**
 * Side sheet sliding in from the right over a dimmed page; Esc, ✕ or the overlay close it.
 * Not a modal <dialog>: menus, selects and toasts (portalled to <body>) must stay usable on top of it.
 */
export function Sheet({ onClose, label, header, footer, children, wide = false }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  // The server has no <body> to put the sheet in, so it appears once the page is running in the browser.
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);

  useEffect(() => {
    if (!inBrowser) return;
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // A confirm dialog or an open menu handles its own Esc first.
      if (e.key !== "Escape" || document.querySelector("dialog[open], [role=menu], [role=listbox]")) return;
      // Handled here, so the browser does not also treat this key press as closing a dialog that opens in response.
      e.preventDefault();
      close.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus();
    };
  }, [inBrowser]);

  if (!inBrowser) return null;
  return createPortal(
    <>
      <div className="fixed inset-0 z-40 animate-fade-in bg-[rgba(0,0,0,0.4)]" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`fixed inset-y-0 right-0 z-40 flex ${wide ? "w-[min(1080px,100vw)]" : "w-[min(640px,100vw)]"} animate-sheet-in flex-col border-l bg-card text-foreground shadow-lg outline-none`}
      >
        {/* One line of text makes it 56 px, the height of the page's top bar. */}
        <header className="flex min-h-14 shrink-0 items-start gap-4 border-b px-4 pt-3.5 pb-[13px] sm:px-6">
          <div className="min-w-0 flex-1">{header}</div>
          <Button variant="ghost" size="icon-sm" className="-my-0.5" onClick={onClose} aria-label="Close">
            <X />
          </Button>
        </header>
        <div className="@container flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 py-6 sm:px-6">{children}</div>
        {footer && <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-4 sm:px-6">{footer}</footer>}
      </div>
    </>,
    document.body,
  );
}
