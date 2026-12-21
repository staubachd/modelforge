import { useEffect, useMemo, useRef, useState } from "react";
import { gzipSync } from "fflate";
import { api } from "../api";
import { normalize, readMeshFile, toBinaryStl, toGeometry, type ImportedMesh } from "../openscad/meshImport";
import { computeStats, partPayload, renderModel, toBase64 } from "../openscad/render";
import { REF_VIEWS, snapshots, VIEWS } from "../openscad/snapshot";
import { groupPieces, importCode, titleFromFile, type ImportPart } from "../tools/importModel";
import { startKey } from "./concept";
import { suggestName } from "./RefUpload";
import { locale, rich, t, tn, tx } from "../i18n";

const MAX_MB = 150;
export const isMeshFile = (f: File) => /\.(stl|3mf)$/i.test(f.name);

/**
 * „Datei importieren“: Eine vorhandene STL/3MF wird zu einem neuen Modell. Die Datei liegt als Referenz im Projekt,
 * Version 1 bindet sie per import() ein – mit Reglern für Größe und Lage. Danach lässt sie sich wie jedes Modell
 * mit Claude abändern (Löcher, Text, Kürzen …).
 */
export default function ImportDialog({
  initialFile,
  buildVolume,
  close,
  open,
}: {
  initialFile?: File | null;
  buildVolume: [number, number, number];
  close: () => void;
  open: (id: number) => void;
}) {
  const [file, setFile] = useState<File | null>(initialFile ?? null);
  const [mesh, setMesh] = useState<ImportedMesh | null>(null);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState(initialFile ? titleFromFile(initialFile.name) : "");
  const [origin, setOrigin] = useState<"eigen" | "fremd" | "">("");
  const [split, setSplit] = useState(true);
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!isMeshFile(f)) return setError(t("Bitte eine STL- oder 3MF-Datei wählen."));
    setError("");
    setFile(f);
    setTitle(titleFromFile(f.name));
  };

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    setMesh(null);
    setParsing(true);
    (async () => {
      if (file.size > MAX_MB * 1024 * 1024) throw new Error(t("Die Datei ist größer als {MAX_MB} MB.", { MAX_MB }));
      const m = await readMeshFile(file);
      normalize(m.positions); // wirkt auch auf die einzelnen Netze (Ausschnitte desselben Puffers)
      return m;
    })()
      .then((m) => !cancelled && setMesh(m))
      .catch((e) => !cancelled && setError(e.message ?? String(e)))
      .finally(() => !cancelled && setParsing(false));
    return () => {
      cancelled = true;
    };
  }, [file]);

  const parts: ImportPart[] = useMemo(() => {
    if (!mesh) return [];
    const grouped = groupPieces(mesh.pieces);
    if (split || grouped.length === 1) return grouped;
    return [{ key: "modell", label: "Modell", color: grouped[0].color, object: "", positions: mesh.positions }];
  }, [mesh, split]);
  const canSplit = useMemo(() => (mesh ? groupPieces(mesh.pieces).length > 1 : false), [mesh]);

  const preview = useMemo(() => {
    if (!parts.length) return null;
    const geos = parts.map((p) => ({ geometry: toGeometry(p.positions), color: p.color }));
    const stats = computeStats(geos.map((g) => g.geometry));
    return { image: snapshots(geos)[0], stats };
  }, [parts]);

  const tooBig = !!preview && preview.stats.triangles > 1_000_000;
  const exceeds = !!preview && preview.stats.size.some((n, i) => n > buildVolume[i]);

  const create = async () => {
    if (!file || !mesh || !origin || !title.trim() || busy) return;
    let projectId: number | null = null;
    try {
      setBusy(t("Lege Modell an …"));
      const foreign = origin === "fremd" ? t(" (fremde Datei – nur privat)") : "";
      const briefing = [t("Importiert aus „{name}“{foreign}.", { name: file.name, foreign }), wish.trim()].filter(Boolean).join("\n\n");
      projectId = (await api.createProject(title.trim().slice(0, 120), briefing)).id;

      const base = suggestName(file.name);
      const files: Record<string, Uint8Array> = {};
      const withRefs: (ImportPart & { ref: string })[] = [];
      for (const [i, p] of parts.entries()) {
        setBusy(parts.length > 1 ? t("Lade Teil {nr} von {total} hoch …", { nr: i + 1, total: parts.length }) : t("Lade Datei hoch …"));
        const geometry = toGeometry(p.positions);
        const stl = toBinaryStl(p.positions);
        const ref = await api.uploadRef(projectId, {
          name: parts.length > 1 ? `${base}-${p.key}.stl` : `${base}.stl`,
          originalName: file.name,
          origin,
          stl: toBase64(gzipSync(stl, { level: 6 })),
          gz: true,
          stats: computeStats([geometry]),
          images: snapshots([{ geometry, color: "#9AA4AF" }], REF_VIEWS),
        });
        files[ref.name] = stl;
        withRefs.push({ ...p, ref: ref.name });
      }

      setBusy(t("Rendere Version 1 …"));
      const code = importCode(file.name, withRefs);
      const r = await renderModel(code, files, buildVolume);
      if (!r.ok || !r.parts.length)
        throw new Error(
          t("OpenSCAD kann die Datei nicht verarbeiten: {error}. Häufige Ursache ist ein nicht geschlossenes Netz – in Bambu Studio „Modell reparieren“ und erneut exportieren.", { error: tx(r.error) ?? t("unbekannter Fehler") }),
        );
      setBusy(t("Speichere Version 1 …"));
      await api.saveVersion(projectId, {
        code,
        stats: r.stats,
        parts: r.parts.map(partPayload),
        thumbnail: snapshots(r.parts, VIEWS.slice(0, 1), { lines: true })[0],
        note: `Importiert aus ${file.name}`,
      });
      if (wish.trim())
        try {
          sessionStorage.setItem(startKey(projectId), wish.trim());
        } catch {
          /* ohne Sitzungsspeicher startet der Nutzer selbst */
        }
      open(projectId);
    } catch (e: any) {
      // Halbfertiges Projekt nicht in der Bibliothek liegen lassen
      if (projectId != null) await api.deleteProject(projectId).catch(() => undefined);
      setError(e.message ?? String(e));
      setBusy(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => !busy && !file && close()}>
      <div
        className="modal wide import-dialog"
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          if (busy || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
        onDrop={(e) => {
          if (busy || !e.dataTransfer.files.length) return;
          e.preventDefault();
          setDropping(false);
          pick(e.dataTransfer.files[0]);
        }}
      >
        <h3>{t("Datei importieren")}</h3>
        <input ref={input} type="file" accept=".stl,.3mf" hidden onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))} />
        {!file ? (
          <button type="button" className={`drop-zone import-drop ${dropping ? "active" : ""}`} onClick={() => input.current?.click()}>
            <strong>{t("STL oder 3MF wählen")}</strong>
            <span className="muted small">{t("Klicken oder Datei hierher ziehen – auch 3MF-Projekte aus Bambu Studio")}</span>
          </button>
        ) : (
          <div className="ref-upload">
            <div className="ref-preview">{preview ? <img src={`data:image/png;base64,${preview.image}`} alt="" /> : parsing && <div className="spinner" />}</div>
            <div className="ref-form">
              <div className="muted small">
                {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB{" "}
                {!busy && (
                  <button type="button" className="link-btn" onClick={() => input.current?.click()}>
                    {t("Andere Datei")}
                  </button>
                )}
              </div>
              {preview && (
                <div>
                  <strong>{preview.stats.size.map((n) => n.toFixed(1)).join(" × ")} mm</strong>
                  <div className="muted small">
                    {tn(preview.stats.triangles, "{n} Dreieck", "{n} Dreiecke", { n: preview.stats.triangles.toLocaleString(locale()) })}
                    {mesh && mesh.objects > 1 && ` · ${t("{n} Objekte", { n: mesh.objects })}`}
                  </div>
                  {exceeds && <div className="warn-text small">{t("Größer als der Bauraum – nach dem Import mit „Skalierung“ verkleinern.")}</div>}
                  {tooBig && <div className="warn-text small">{t("Sehr detailreich – Rendern kann im Browser langsam werden.")}</div>}
                  {mesh?.painted && (
                    <div className="warn-text small">{t("Aufgemalte Farben (Farbmalen im Slicer) werden nicht übernommen – nur Farben ganzer Teile.")}</div>
                  )}
                </div>
              )}
              {canSplit && (
                <label className="checkbox">
                  <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} disabled={!!busy} />
                  {t("Teile getrennt übernehmen (mit Farben aus der Datei)")}
                </label>
              )}
              {parts.length > 1 && (
                <ul className="import-parts">
                  {parts.map((p) => (
                    <li key={p.key}>
                      <span className="swatch" style={{ background: p.color }} />
                      {tx(p.label)}
                      {p.object && parts.filter((x) => x.object === p.object).length > 1 && <span className="muted small">{" "}{t("· Objekt {object}", { object: p.object })}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <label>
                {t("Titel")}
                <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={!!busy} />
              </label>
              <fieldset className="origin" disabled={!!busy}>
                <legend>{t("Herkunft der Datei")}</legend>
                <label>
                  <input type="radio" checked={origin === "eigen"} onChange={() => setOrigin("eigen")} />
                  <span>
                    {rich("<b>Eigene Datei</b> – selbst konstruiert oder mit Gewerbelizenz; Ergebnis darf verkauft werden")}
                  </span>
                </label>
                <label>
                  <input type="radio" checked={origin === "fremd"} onChange={() => setOrigin("fremd")} />
                  <span>
                    {rich("<b>Fremde Datei – nur privat</b> – z. B. aus dem Internet ohne Gewerbelizenz; das Modell wird als „nur privat“ markiert")}
                  </span>
                </label>
              </fieldset>
              <label>
                {t("Was soll Claude ändern?")}{" "}<span className="muted">{t("(optional – Claude startet dann gleich)")}</span>
                <textarea
                  rows={3}
                  value={wish}
                  onChange={(e) => setWish(e.target.value)}
                  disabled={!!busy}
                  placeholder={t("z. B. Zwei Schraublöcher 4 mm an der Rückwand, „Werkstatt“ vorne eingravieren, Fuß 5 mm kürzer")}
                />
              </label>
            </div>
          </div>
        )}
        <p className="muted small">
          {t("Größe, Drehung, Spiegeln und Abschneiden stellst du danach mit den Reglern ein – ohne Claude. Formänderungen am Netz (Löcher, Aussparungen, Text, Anbauten) macht Claude im Chat.")}
        </p>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button onClick={close} disabled={!!busy}>
            {t("Abbrechen")}
          </button>
          <button className="primary" disabled={!mesh || !origin || !title.trim() || !!busy} onClick={() => void create()}>
            {busy ?? (wish.trim() ? t("Importieren und Claude starten") : t("Importieren"))}
          </button>
        </div>
      </div>
    </div>
  );
}
