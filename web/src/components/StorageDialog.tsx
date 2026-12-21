import { Fragment, useEffect, useState } from "react";
import { api, type StorageKind, type StorageOverview } from "../api";
import { locale, rich, t, tn } from "../i18n";

export const fmtBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) (v /= 1024), i++;
  return `${v.toLocaleString(locale(), { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
};

const sizeOrDash = (n: number) => (n ? fmtBytes(n) : "–");

const fmtDateTime = (ms: number) =>
  new Date(ms).toLocaleString(locale(), { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

const KINDS:{ key: StorageKind; label: string }[] = [
  { key: "stl", label: t("STL-Modelle") },
  { key: "3mf", label: t("3MF-Exporte") },
  { key: "png", label: t("Vorschaubilder") },
  { key: "scad", label: t("OpenSCAD-Code") },
  { key: "refs", label: t("Referenzen") },
  { key: "other", label: t("Sonstiges") },
];

/** Speicherbelegung der Ablage auf dem NAS (Kopfzeile → „Speicher“). */
export function StorageDialog({ close, open }: { close: () => void; open: (id: number) => void }) {
  const [data, setData] = useState<StorageOverview | null>(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pruning, setPruning] = useState(false);
  const [pruned, setPruned] = useState<string | null>(null);
  const load = () => api.storage().then(setData).catch((e) => setError(e.message));
  useEffect(() => void load(), []);
  const max = data?.projects[0]?.total || 1;

  const prune = async () => {
    const keep = data?.keepModelFiles ?? 3;
    if (!confirm(t("Bei allen Modellen die STL- und 3MF-Dateien aller Versionen außer den neuesten {keep} entfernen?\n\nCode, Vorschaubilder und Versionsliste bleiben erhalten – ältere Versionen lassen sich jederzeit öffnen und neu rendern.", { keep })))
      return;
    setPruning(true);
    try {
      const { freed } = await api.pruneStorage();
      setPruned(freed ? t("{size} freigegeben.", { size: fmtBytes(freed) }) : t("Nichts zu entfernen."));
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setPruning(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h3>{t("Speicher auf dem NAS")}</h3>
        {error && <div className="form-error">{error}</div>}
        {!data && !error && <p className="muted">{t("Ermittle Dateigrößen …")}</p>}
        {data && (
          <>
            <div className="storage-summary">
              <div>
                <span className="muted small">{t("Belegt durch die App")}</span>
                <strong>{fmtBytes(data.total)}</strong>
              </div>
              {data.disk && (
                <div>
                  <span className="muted small">{t("Frei auf dem Volume")}</span>
                  <strong>
                    {fmtBytes(data.disk.free)} <span className="muted small">{t("von {size}", { size: fmtBytes(data.disk.size) })}</span>
                  </strong>
                </div>
              )}
              <div>
                <span className="muted small">{t("Modelle")}</span>
                <strong>{data.projects.length}</strong>
              </div>
            </div>

            <table className="usage-table">
              <tbody>
                {KINDS.filter((k) => data.sizes[k.key] > 0).map((k) => (
                  <tr key={k.key}>
                    <td>{k.label}</td>
                    <td>{fmtBytes(data.sizes[k.key])}</td>
                  </tr>
                ))}
                {data.otherTotal > 0 && (
                  <tr>
                    <td>{t("Außerhalb der Modellordner")}</td>
                    <td>{fmtBytes(data.otherTotal)}</td>
                  </tr>
                )}
              </tbody>
            </table>

            <h4>{t("Nach Modell")}</h4>
            {data.projects.length === 0 ? (
              <p className="muted">{t("Noch keine Dateien abgelegt.")}</p>
            ) : (
              <div className="usage-scroll storage-scroll">
                <table className="usage-table storage-table">
                  <thead>
                    <tr>
                      <th>{t("Modell")}</th>
                      <th>{t("Versionen")}</th>
                      <th>{t("STL")}</th>
                      <th>3MF</th>
                      <th>{t("Bilder")}</th>
                      <th>{t("Referenzen")}</th>
                      <th>{t("Gesamt")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.projects.map((p) => (
                      <Fragment key={p.folder}>
                        <tr className="storage-row" onClick={() => setExpanded(expanded === p.folder ? null : p.folder)} title={t("Klicken für Größe je Version")}>
                          <td>
                            <span className="storage-caret">{expanded === p.folder ? "▾" : "▸"}</span>
                            {p.title ?? <em className="muted">{t("{folder} (ohne Modell in der Datenbank)", { folder: p.folder })}</em>}
                          </td>
                          <td>{p.versions.length}</td>
                          <td>{fmtBytes(p.sizes.stl)}</td>
                          <td>{p.sizes["3mf"] ? fmtBytes(p.sizes["3mf"]) : "–"}</td>
                          <td>{fmtBytes(p.sizes.png)}</td>
                          <td>{p.sizes.refs ? fmtBytes(p.sizes.refs) : "–"}</td>
                          <td>
                            <strong>{fmtBytes(p.total)}</strong>
                            <div className="bar storage-bar">
                              <div style={{ width: `${(p.total / max) * 100}%` }} />
                            </div>
                          </td>
                        </tr>
                        {expanded === p.folder && (
                          <tr className="storage-detail">
                            <td colSpan={7}>
                              {p.versions.length > 0 && (
                                <table className="usage-table storage-versions">
                                  <thead>
                                    <tr>
                                      <th>{t("Version")}</th>
                                      <th>{t("Erstellt")}</th>
                                      <th>{t("Von")}</th>
                                      <th>{t("Code")}</th>
                                      <th>{t("STL")}</th>
                                      <th>3MF</th>
                                      <th>{t("Bild")}</th>
                                      <th>{t("Gesamt")}</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {p.versions.map((v) => (
                                      <tr key={v.nr}>
                                        <td>v{v.nr}</td>
                                        <td>{v.createdAt ? fmtDateTime(v.createdAt) : "–"}</td>
                                        <td>{v.source === "claude" ? "Claude" : v.source === "manuell" ? t("Manuell") : (v.source ?? "–")}</td>
                                        <td>{sizeOrDash(v.sizes.scad)}</td>
                                        <td>{v.sizes.stl ? fmtBytes(v.sizes.stl) : <span className="muted" title={t("Beim Öffnen der Version neu gerendert")}>{t("aufgeräumt")}</span>}</td>
                                        <td>{sizeOrDash(v.sizes["3mf"])}</td>
                                        <td>{sizeOrDash(v.sizes.png)}</td>
                                        <td>
                                          <strong>{fmtBytes(v.bytes)}</strong>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                              <div className="muted small">
                                {tn(p.files, "{n} Datei", "{n} Dateien")} · {t("Ordner {folder}", { folder: p.folder })}
                                {p.id != null && (
                                  <>
                                    {" · "}
                                    <button className="link-btn" onClick={() => (close(), open(p.id!))}>
                                      {t("Modell öffnen")}
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="muted small">
              {rich(
                "Ablageordner: {dir}. Jede Version speichert Code und ein Vorschaubild. STL-Dateien (bei mehreren Teilen jedes Teil zusätzlich einzeln) und exportierte 3MF behalten nur die neuesten {n} Versionen eines Modells – ältere werden beim Speichern einer neuen Version automatisch entfernt und lassen sich jederzeit neu rendern.",
                { dir: <code>{data.dataDir}</code>, n: data.keepModelFiles },
              )}
            </p>
            <div className="storage-prune">
              <button disabled={pruning} onClick={() => void prune()}>
                {pruning ? t("Räume auf …") : t("Bestehende Modelle jetzt aufräumen")}
              </button>
              {pruned && <span className="muted small">{pruned}</span>}
            </div>
          </>
        )}
        <div className="modal-actions">
          <button onClick={close}>{t("Schließen")}</button>
        </div>
      </div>
    </div>
  );
}
