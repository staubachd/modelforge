import { useEffect, useMemo, useRef, useState } from "react";
import { api, STATUS_LABELS, type ProjectSummary } from "../api";
import { locale, t } from "../i18n";

export interface Command {
  label: string;
  hint?: string;
  run: () => void;
}

interface Props {
  close: () => void;
  open: (id: number) => void;
  /** Feste Befehle (Bereiche, Werkzeuge, Optionen). */
  commands: Command[];
}

const norm = (s: string) => s.toLocaleLowerCase(locale());

/** Strg+K: Modell öffnen oder Befehl ausführen – Tippen filtert, Pfeiltasten wählen, Enter führt aus. */
export default function CommandPalette({ close, open, commands }: Props) {
  const [q, setQ] = useState("");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => void api.projects("", "").then(setProjects).catch(() => setProjects([])), []);

  const items = useMemo<Command[]>(() => {
    const needle = norm(q.trim());
    const models = projects
      .filter((p) => !needle || norm(`${p.title} ${p.tags}`).includes(needle))
      .slice(0, needle ? 12 : 6)
      .map((p) => ({ label: p.title, hint: STATUS_LABELS[p.status] ?? p.status, run: () => open(p.id) }));
    const cmds = commands.filter((c) => !needle || norm(c.label).includes(needle));
    return [...models, ...cmds];
  }, [q, projects, commands, open]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    c.run();
  };

  return (
    <div className="modal-backdrop palette-backdrop" onClick={close}>
      <div className="palette" role="dialog" aria-label={t("Modell öffnen oder Befehl ausführen")} onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={q}
          placeholder={t("Modell oder Befehl suchen …")}
          aria-label={t("Suchen")}
          aria-controls="palette-list"
          aria-activedescendant={items.length ? `palette-${active}` : undefined}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, items.length - 1));
            else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
            else if (e.key === "Enter") run(items[active]);
            else if (e.key === "Escape") close();
            else return;
            e.preventDefault();
          }}
        />
        <ul id="palette-list" role="listbox" ref={listRef}>
          {items.length === 0 && <li className="palette-empty">{t("Nichts gefunden.")}</li>}
          {items.map((c, i) => (
            <li
              key={`${c.label}-${i}`}
              id={`palette-${i}`}
              data-i={i}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : ""}
              onMouseMove={() => setActive(i)}
              onClick={() => run(c)}
            >
              <span>{c.label}</span>
              {c.hint && <span className="palette-hint">{c.hint}</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
