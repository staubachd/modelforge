import type { Version } from "../api";
import { locale, t, tx } from "../i18n";

const fmt = (ms: number) =>
  new Date(ms).toLocaleString(locale(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

interface Props {
  versions: Version[];
  current: number | null;
  /** Version, die gerade als orangefarbener Vergleich eingeblendet ist. */
  comparing: number | null;
  /** Vergleichsversion wird gerade gerendert. */
  comparingBusy: boolean;
  onSelect: (v: Version) => void;
  onCompare: (v: Version) => void;
  onDiff: (v: Version) => void;
  onDuplicate: (v: Version) => void;
}

export default function Versions({ versions, current, comparing, comparingBusy, onSelect, onCompare, onDiff, onDuplicate }: Props) {
  if (!versions.length) return <div className="panel-empty">{t("Noch keine Versionen.")}</div>;
  // Knöpfe in der Karte sollen die Karte nicht gleichzeitig öffnen.
  const act = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  return (
    <div className="versions">
      {[...versions].reverse().map((v) => (
        <div
          key={v.id}
          role="button"
          tabIndex={0}
          className={`version ${v.id === current ? "current" : ""}`}
          onClick={() => onSelect(v)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onSelect(v))}
        >
          <img src={`/api/versions/${v.id}/png`} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
          <div className="version-body">
            <div className="version-title">
              v{v.nr} <span className={`chip src-${v.source}`}>{v.source === "claude" ? "Claude" : t("Manuell")}</span>
            </div>
            {v.note && <div className="version-note">{tx(v.note)}</div>}
            <div className="muted small">
              {v.stats ? v.stats.size.map((n) => n.toFixed(0)).join("×") + " mm · " : ""}
              {fmt(v.createdAt)}
              {v.createdBy ? ` · ${v.createdBy}` : ""}
            </div>
            <div className="version-actions">
              {v.id !== current && (
                <button
                  className={`small-btn ${comparing === v.id ? "active-btn" : ""}`}
                  disabled={comparingBusy}
                  onClick={act(() => onCompare(v))}
                  title={t("Diese Version orange über dem aktuellen Modell einblenden")}
                >
                  {comparing === v.id ? t("Vergleich aus") : comparingBusy ? "…" : t("Vergleichen")}
                </button>
              )}
              <button className="small-btn" onClick={act(() => onDiff(v))} title={t("Code dieser Version mit dem aktuellen Stand vergleichen")}>
                {t("Code-Diff")}
              </button>
              <button className="small-btn" onClick={act(() => onDuplicate(v))} title={t("Neues Modell ab dieser Version anlegen")}>
                {t("Als neues Modell")}
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
