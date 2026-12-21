import { useEffect, useState } from "react";
import { api, STATUS_LABELS, type ProjectSummary, type RateLimit } from "../api";
import { fmtUsd } from "./UsageDialogs";
import NewModelDialog from "./NewModelDialog";
import { isMeshFile } from "./ImportDialog";
import { locale, t, tn } from "../i18n";

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString(locale(), { day: "2-digit", month: "2-digit", year: "numeric" });

/** „vor 20 Minuten“, „gestern“ … – für die Kachel „Weiterarbeiten“. */
function ago(ms: number) {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return t("gerade eben");
  if (min < 60) return tn(min, "vor {n} Minute", "vor {n} Minuten");
  const h = Math.round(min / 60);
  if (h < 24) return tn(h, "vor {n} Stunde", "vor {n} Stunden");
  const d = Math.round(h / 24);
  return tn(d, "gestern", "vor {n} Tagen");
}

/** Status in Reihenfolge des Ablaufs; „Archiv“ steht hinten. */
const STATUS_ORDER = Object.keys(STATUS_LABELS);
const QUOTA: [string, string][] = [
  ["five_hour", t("5 Stunden")],
  ["seven_day", t("Woche")],
];
const pct = (l?: RateLimit) => (l?.utilization == null ? null : l.utilization <= 1 ? l.utilization * 100 : l.utilization);

export default function Library({ open, onImport }: { open: (id: number) => void; onImport: (file?: File) => void }) {
  const [dropping, setDropping] = useState(false);
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  // Auswahlmodus zum Löschen mehrerer Modelle
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [reload, setReload] = useState(0);
  const [limits, setLimits] = useState<RateLimit[]>([]);
  useEffect(() => void api.usage().then((u) => setLimits(u.rateLimits)).catch(() => setLimits([])), []);

  useEffect(() => {
    // Nur die Antwort auf die neueste Suche übernehmen – eine langsamere ältere würde sie sonst überschreiben.
    let stale = false;
    const timer = setTimeout(() => {
      setError("");
      api
        .projects(q, "")
        .then((r) => !stale && setItems(r))
        .catch((e) => !stale && setError(e.message));
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q, reload]);

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  const deleteSelected = async () => {
    const chosen = items?.filter((p) => selected.has(p.id)) ?? [];
    if (!chosen.length) return;
    const names =
      chosen.slice(0, 8).map((p) => `• ${p.title}`).join("\n") +
      (chosen.length > 8 ? `\n${t("… und {n} weitere", { n: chosen.length - 8 })}` : "");
    const question =
      `${tn(chosen.length, "{n} Modell endgültig löschen?", "{n} Modelle endgültig löschen?")}\n\n${names}\n\n` +
      t("Alle Versionen, Dateien und der Chatverlauf werden entfernt. Das kann nicht rückgängig gemacht werden.");
    if (!confirm(question)) return;
    setDeleting(true);
    const failed: string[] = [];
    for (const p of chosen) {
      try {
        await api.deleteProject(p.id);
      } catch (e: any) {
        failed.push(`${p.title}: ${e.message}`);
      }
    }
    setDeleting(false);
    stopSelecting();
    setReload((n) => n + 1);
    if (failed.length) alert(t("Nicht gelöscht:\n{list}", { list: failed.join("\n") }));
  };

  const counts = new Map<string, number>();
  for (const p of items ?? []) counts.set(p.status, (counts.get(p.status) ?? 0) + 1);
  const shown = items?.filter((p) => !status || p.status === status);
  const recent = !q && items?.length ? items.reduce((a, b) => (b.updated_at > a.updated_at ? b : a)) : null;
  const selling = counts.get("verkauf") ?? 0;

  return (
    <div
      className={`library ${dropping ? "dropping" : ""}`}
      onDragOver={(e) => {
        if (creating || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
      onDrop={(e) => {
        const f = e.dataTransfer.files[0];
        setDropping(false);
        if (!f || creating) return;
        e.preventDefault();
        if (isMeshFile(f)) onImport(f);
        else alert(t("Zum Importieren eine STL- oder 3MF-Datei hierher ziehen."));
      }}
    >
      <div className="library-head">
        <div>
          <h1>{t("Modelle")}</h1>
          {items && (
            <p className="muted">
              {tn(items.length, "{n} Modell", "{n} Modelle")}
              {selling > 0 && t(", {n} davon im Verkauf", { n: selling })}
            </p>
          )}
        </div>
        <span className="spacer" />
        {selecting ? (
          <>
            <button onClick={() => setSelected(new Set(shown?.map((p) => p.id)))}>{t("Alle auswählen")}</button>
            <button className="danger-solid" disabled={!selected.size || deleting} onClick={() => void deleteSelected()}>
              {deleting ? t("Lösche …") : t("{n} löschen", { n: selected.size })}
            </button>
            <button onClick={stopSelecting}>{t("Fertig")}</button>
          </>
        ) : (
          <>
            <button onClick={() => onImport()} title={t("Vorhandene STL- oder 3MF-Datei als neues Modell übernehmen (auch per Hineinziehen)")}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
              </svg>
              {t("Datei importieren")}
            </button>
            <button className="primary" onClick={() => setCreating(true)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              {t("Neues Modell")}
            </button>
          </>
        )}
      </div>

      {!selecting && (recent || limits.length > 0) && (
        <div className="library-overview">
          {recent && (
            <button className="continue-card" onClick={() => open(recent.id)}>
              <span className="continue-thumb">
                {recent.versions > 0 && (
                  <img src={`/api/projects/${recent.id}/thumb?t=${recent.updated_at}`} alt="" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
                )}
              </span>
              <span className="continue-body">
                <span className="muted small">{t("Weiterarbeiten, zuletzt geändert {updated_at}", { updated_at: ago(recent.updated_at) })}</span>
                <span className="continue-title">{recent.title}</span>
                <span className="muted small">
                  {STATUS_LABELS[recent.status] ?? recent.status}{t(", Version {versions}", { versions: recent.versions })}
                </span>
              </span>
            </button>
          )}
          {limits.length > 0 && (
            <div className="quota-card" title={t("Auslastung des Claude-Abos (gemeldet während der Aufträge)")}>
              <span className="small">{t("Abo-Kontingent")}</span>
              {QUOTA.map(([type, label]) => {
                const v = pct(limits.find((l) => l.type === type));
                return (
                  <div key={type} className="quota-row">
                    <span className="muted">{label}</span>
                    <span className="bar" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, v ?? 0)}%` }} className={v != null && v >= 80 ? "high" : ""} />
                    </span>
                    <span>{v == null ? "–" : `${Math.round(v)} %`}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="library-bar">
        <input className="search" aria-label={t("Modelle durchsuchen")} placeholder={t("Titel, Schlagwort oder Briefing")} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="status-filter" role="group" aria-label={t("Nach Status filtern")}>
          {[["", t("Alle"), items?.length ?? 0] as const, ...STATUS_ORDER.map((k) => [k, STATUS_LABELS[k], counts.get(k) ?? 0] as const)]
            .filter(([k, , n]) => !k || n > 0 || k === status)
            .map(([k, label, n]) => (
              <button key={k || "alle"} className={`filter-chip ${status === k ? "active" : ""}`} aria-pressed={status === k} onClick={() => setStatus(k)}>
                {label}
                <span className="count">{n}</span>
              </button>
            ))}
        </div>
        <span className="spacer" />
        {!selecting && !!items?.length && <button onClick={() => setSelecting(true)}>{t("Auswählen")}</button>}
      </div>
      {selecting && <p className="muted small select-hint">{t("Modelle zum Löschen anklicken.")}</p>}
      {error && <div className="form-error">{error}</div>}

      {creating && <NewModelDialog close={() => setCreating(false)} open={open} />}

      {items && items.length === 0 && (
        <div className="empty-state">
          {q ? (
            <p>{t("Keine Treffer für „{q}“.", { q })}</p>
          ) : (
            <>
              <p>{t("Noch keine Modelle.")}</p>
              <button className="primary" onClick={() => setCreating(true)}>
                {t("Erstes Modell anlegen")}
              </button>
            </>
          )}
        </div>
      )}
      {shown && items && items.length > 0 && shown.length === 0 && (
        <div className="empty-state">
          <p>{q ? t("In diesem Status liegt gerade kein Modell mit diesem Suchbegriff.") : t("In diesem Status liegt gerade kein Modell.")}</p>
        </div>
      )}
      <div className="cards">
        {shown?.map((p) => (
          <button
            key={p.id}
            className={`card ${selecting ? "selectable" : ""} ${selected.has(p.id) ? "selected" : ""}`}
            aria-pressed={selecting ? selected.has(p.id) : undefined}
            onClick={() => (selecting ? toggle(p.id) : open(p.id))}
          >
            {selecting && <span className="check">{selected.has(p.id) ? "✓" : ""}</span>}
            <div className="thumb">
              {p.versions > 0 ? (
                <img src={`/api/projects/${p.id}/thumb?t=${p.updated_at}`} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
              ) : (
                <span className="muted">{t("Noch keine Version")}</span>
              )}
              {p.foreign_refs > 0 && (
                <span className="thumb-badge" title={t("Enthält fremde Datei – nicht verkaufen")}>
                  {t("Fremddatei – nur privat")}
                </span>
              )}
            </div>
            <div className="card-body">
              <div className="card-title">{p.title}</div>
              <div className="card-meta">
                <span className={`status-text status-${p.status}`}>{STATUS_LABELS[p.status] ?? p.status}</span>
                <span className="spacer" />
                <span>v{p.versions}</span>
              </div>
              <div className="card-meta faint">
                <span>{fmtDate(p.updated_at)}</span>
                {p.created_by && <span>{p.created_by}</span>}
                {p.cost_usd > 0 && <span title={t("Claude-Verbrauch (API-Gegenwert)")}>≈ {fmtUsd(p.cost_usd)}</span>}
              </div>
              {p.tags && <div className="card-tags">{p.tags}</div>}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
