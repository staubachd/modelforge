import { useEffect, useRef, useState, type ReactNode } from "react";

interface Props {
  /** Hauptaktion (Beschriftung und Klick). */
  label: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  /** Weitere Aktionen im Ausklappmenü. */
  items: { label: string; title?: string; onClick: () => void; disabled?: boolean }[];
  menuLabel: string;
}

/** Hauptknopf mit Ausklappmenü daneben, z. B. „Export 3MF“ + STL/SCAD/ZIP. */
export default function SplitButton({ label, onClick, disabled, title, items, menuLabel }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="split-btn" ref={ref}>
      <button className="primary" disabled={disabled} onClick={onClick} title={title}>
        {label}
      </button>
      <button
        className="primary split-caret"
        disabled={disabled}
        aria-label={menuLabel}
        title={menuLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="menu-list" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              disabled={it.disabled}
              title={it.title}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
