import { useEffect, useRef, useState, type ReactNode } from "react";

interface Props {
  label: string;
  className?: string;
  /** Draws the button, which has to pass these two on. */
  button: (props: { "aria-expanded": boolean; onClick: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
}

/** A button with a panel that closes on Escape and on any click outside of it. */
export function Popover({ label, className = "", button, children }: Props) {
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const events = new AbortController();
    const early = { signal: events.signal, capture: true };
    addEventListener("pointerdown", (event) => !area.current?.contains(event.target as Node) && setOpen(false), early);
    addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation(); // one Escape, one effect: it must not clear the selection as well
      setOpen(false);
      area.current?.querySelector("button")?.focus();
    }, early);
    return () => events.abort();
  }, [open]);

  return (
    <div ref={area} className="popover-area">
      {button({ "aria-expanded": open, onClick: () => setOpen(!open) })}
      {open && (
        <div className={`panel popover ${className}`} role="group" aria-label={label}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
