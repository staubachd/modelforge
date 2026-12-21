import { useEffect, useMemo, useState } from "react";
import { gzipSync } from "fflate";
import { api, type Ref } from "../api";
import { normalize, readMeshFile, toBinaryStl, toGeometry, type ImportedMesh } from "../openscad/meshImport";
import { computeStats, toBase64 } from "../openscad/render";
import { groupPieces, type ImportPart } from "../tools/importModel";
import { REF_VIEWS, snapshots } from "../openscad/snapshot";
import { isSvgFile, readSvg, type SvgRef } from "../tools/svg";
import { locale, rich, t, tn, tx } from "../i18n";

const MAX_MB = 150;
/** Längere Bildseite in Pixeln – mehr Auflösung bringt Claude nichts, kostet nur Token und Speicher. */
const PHOTO_MAX_PX = 1568;

/** Rasterbilder (SVG ist eine eigene Art: Vektor-Referenz, per import() einbindbar). */
export const isPhotoFile = (f: File) => !isSvgFile(f) && (f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name));
export const isRefFile = (f: File) => isPhotoFile(f) || isSvgFile(f) || /\.(stl|3mf)$/i.test(f.name);

export const suggestName = (file: string) =>
  file
    .replace(/\.(stl|3mf|svg|jpe?g|png|webp|gif|heic)$/i, "")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // ș → s, ă → a, é → e
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50) || "referenz";

/** Foto einlesen (Ausrichtung laut EXIF), verkleinern und als JPEG (base64 ohne Präfix) liefern. */
export async function readPhoto(file: File): Promise<{ jpeg: string; width: number; height: number }> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error(t("Der Browser kann dieses Bildformat nicht lesen (z. B. HEIC) – bitte als JPEG oder PNG speichern."));
  });
  const s = Math.min(1, PHOTO_MAX_PX / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // Transparenz (PNG) wird weiß statt schwarz
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return { jpeg: canvas.toDataURL("image/jpeg", 0.85).split(",")[1], width: canvas.width, height: canvas.height };
}

type Parsed =
  | { kind: "modell"; mesh: ImportedMesh }
  | { kind: "foto"; jpeg: string; width: number; height: number }
  | { kind: "vektor"; svg: SvgRef };

/** Ergebnis des Dialogs. `add` ist gesetzt, wenn die Datei als neues Druckobjekt ins Modell soll. */
export interface RefUploadResult {
  refs: Ref[];
  add?: { fileName: string; parts: (ImportPart & { ref: string })[]; stls: Record<string, Uint8Array> };
}

/**
 * Dialog: Datei einlesen, Vorschau zeigen, Herkunft abfragen, hochladen. 3D-Dateien werden standardmäßig gleich
 * als eigenes Druckobjekt zum Modell hinzugefügt (`canAdd`), sonst nur als Referenz für Claude abgelegt.
 */
export default function RefUpload({
  projectId,
  file,
  onDone,
  onCancel,
  canAdd = false,
  colorOffset = 0,
}: {
  projectId: number;
  file: File;
  onDone: (r: RefUploadResult) => void;
  onCancel: () => void;
  canAdd?: boolean;
  /** Farben neuer Teile ab dieser Stelle der Standardpalette – damit sie sich vom vorhandenen Modell abheben. */
  colorOffset?: number;
}) {
  const photo = isPhotoFile(file);
  const vector = isSvgFile(file);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState(suggestName(file.name));
  const [origin, setOrigin] = useState<"eigen" | "fremd" | "">("");
  const [use, setUse] = useState<"add" | "ref">(canAdd ? "add" : "ref");
  const [center, setCenter] = useState(true);
  const [split, setSplit] = useState(true);
  const [busy, setBusy] = useState(false);
  const adding = !photo && !vector && use === "add";
  const centered = adding || center; // eingebaute Dateien liegen immer zentriert vor

  // Einlesen (bei geänderter Zentrierung neu, damit Vorschau und Maße stimmen)
  useEffect(() => {
    let cancelled = false;
    setParsed(null);
    setError("");
    (async (): Promise<Parsed> => {
      if (file.size > MAX_MB * 1024 * 1024) throw new Error(t("Die Datei ist größer als {MAX_MB} MB.", { MAX_MB }));
      if (photo) return { kind: "foto", ...(await readPhoto(file)) };
      if (vector) return { kind: "vektor", svg: await readSvg(file) };
      const mesh = await readMeshFile(file);
      if (centered) normalize(mesh.positions); // wirkt auch auf die einzelnen Netze
      return { kind: "modell", mesh };
    })()
      .then((p) => !cancelled && setParsed(p))
      .catch((e) => !cancelled && setError(e.message ?? String(e)));
    return () => {
      cancelled = true;
    };
  }, [file, photo, vector, centered]);

  const mesh = parsed?.kind === "modell" ? parsed.mesh : null;
  const grouped = useMemo(() => (mesh ? groupPieces(mesh.pieces, colorOffset) : []), [mesh, colorOffset]);
  /** Teile, wie sie hochgeladen werden: einzeln nur beim Hinzufügen mit „Teile getrennt“. */
  const parts: ImportPart[] = useMemo(() => {
    if (!mesh) return [];
    if (adding && split && grouped.length > 1) return grouped;
    return [{ key: "modell", label: "Modell", color: grouped[0]?.color ?? "#9AA4AF", object: "", positions: mesh.positions }];
  }, [mesh, grouped, adding, split]);
  const preview = useMemo(() => {
    if (!parts.length) return null;
    const geos = parts.map((p) => ({ geometry: toGeometry(p.positions), color: adding ? p.color : "#9AA4AF" }));
    return { image: snapshots(geos)[0], stats: computeStats(geos.map((g) => g.geometry)) };
  }, [parts, adding]);

  const upload = async () => {
    if (!parsed || !origin) return;
    setBusy(true);
    try {
      if (parsed.kind === "foto") {
        const ref = await api.uploadRef(projectId, { name: `${name}.jpg`, originalName: file.name, origin, photo: parsed.jpeg, stats: null });
        return onDone({ refs: [ref] });
      }
      if (parsed.kind === "vektor") {
        const v = parsed.svg;
        const ref = await api.uploadRef(projectId, {
          name: `${name}.svg`,
          originalName: file.name,
          origin,
          svg: v.svg,
          stats: v.stats,
          images: [v.preview, v.topView],
        });
        return onDone({ refs: [ref] });
      }
      const refs: Ref[] = [];
      const withRefs: (ImportPart & { ref: string })[] = [];
      const stls: Record<string, Uint8Array> = {};
      for (const p of parts) {
        const geometry = toGeometry(p.positions);
        const stl = toBinaryStl(p.positions);
        const ref = await api.uploadRef(projectId, {
          name: parts.length > 1 ? `${name}-${p.key}.stl` : `${name}.stl`,
          originalName: file.name,
          origin,
          stl: toBase64(gzipSync(stl, { level: 6 })),
          gz: true,
          stats: computeStats([geometry]),
          images: snapshots([{ geometry, color: "#9AA4AF" }], REF_VIEWS),
        });
        refs.push(ref);
        withRefs.push({ ...p, ref: ref.name });
        stls[ref.name] = stl;
      }
      onDone({ refs, add: adding ? { fileName: file.name, parts: withRefs, stls } : undefined });
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  const tooBig = !!preview && preview.stats.triangles > 1_000_000;

  return (
    <div className="modal-backdrop" onClick={() => !busy && (parsed || error) && onCancel()}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h3>{photo ? t("Foto hochladen") : vector ? t("SVG hochladen") : t("Datei hochladen")}</h3>
        <div className="ref-upload">
          <div className="ref-preview">
            {parsed?.kind === "foto" ? (
              <img src={`data:image/jpeg;base64,${parsed.jpeg}`} alt="" />
            ) : parsed?.kind === "vektor" ? (
              <img src={`data:image/png;base64,${parsed.svg.preview}`} alt="" />
            ) : preview ? (
              <img src={`data:image/png;base64,${preview.image}`} alt="" />
            ) : (
              !error && <div className="spinner" />
            )}
          </div>
          <div className="ref-form">
            <div className="muted small">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</div>
            {preview && mesh && (
              <div>
                <strong>{preview.stats.size.map((n) => n.toFixed(1)).join(" × ")} mm</strong>
                <div className="muted small">
                  {tn(preview.stats.triangles, "{n} Dreieck", "{n} Dreiecke", { n: preview.stats.triangles.toLocaleString(locale()) })}
                  {mesh.objects > 1 && ` · ${t("{n} Objekte", { n: mesh.objects })}${adding && split ? "" : ` ${t("(zusammengefasst)")}`}`}
                </div>
                {tooBig && <div className="warn-text small">{t("Sehr detailreich – Rendern mit dieser Datei kann im Browser langsam werden.")}</div>}
                {adding && mesh.painted && (
                  <div className="warn-text small">{t("Aufgemalte Farben (Farbmalen im Slicer) werden nicht übernommen – nur Farben ganzer Teile.")}</div>
                )}
              </div>
            )}
            {parsed?.kind === "foto" && (
              <div className="muted small">
                {t("Wird als {width} × {height} px gespeichert. Claude sieht das Foto, kennt aber keine Maße – schreib wichtige Maße am besten in den Chat.", { width: parsed.width, height: parsed.height })}
              </div>
            )}
            {parsed?.kind === "vektor" && (
              <div>
                <strong>{parsed.svg.stats.size.map((n) => n.toFixed(1)).join(" × ")} mm</strong>
                <div className="muted small">
                  {rich("Vektorgrafik als 2D-Vorlage: Claude kann sie per <code>linear_extrude() import()</code> zu Relief, Schrift-Logo, Ausstecher oder Kontur machen.")}
                </div>
                {parsed.svg.warnings.map((w) => (
                  <div key={w} className="warn-text small">
                    {w}
                  </div>
                ))}
              </div>
            )}
            {!photo && !vector && (
              <fieldset className="origin" disabled={busy}>
                <legend>{t("Was soll mit der Datei passieren?")}</legend>
                <label title={canAdd ? undefined : t("Claude arbeitet gerade an diesem Modell – erst danach lässt sich etwas hinzufügen.")}>
                  <input type="radio" checked={use === "add"} disabled={!canAdd} onChange={() => setUse("add")} />
                  <span>
                    {rich(
                      "<b>Zum Modell hinzufügen</b> – als eigenes Druckobjekt, wird gleich gerendert und als neue Version gespeichert; passt es nicht mit aufs Bett, kommt es auf eine weitere Platte",
                    )}
                  </span>
                </label>
                <label>
                  <input type="radio" checked={use === "ref"} onChange={() => setUse("ref")} />
                  <span>
                    {rich("<b>Nur als Referenz ablegen</b> – Claude nutzt sie auf Zuruf als Vorlage oder baut sie gezielt ein")}
                  </span>
                </label>
              </fieldset>
            )}
            {adding && grouped.length > 1 && (
              <label className="checkbox">
                <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} disabled={busy} />
                {t("Teile getrennt übernehmen ({n} Teile, mit Farben aus der Datei)", { n: grouped.length })}
              </label>
            )}
            {adding && parts.length > 1 && (
              <ul className="import-parts">
                {parts.map((p) => (
                  <li key={p.key}>
                    <span className="swatch" style={{ background: p.color }} />
                    {tx(p.label)}
                  </li>
                ))}
              </ul>
            )}
            <label>
              {photo ? t("Name") : t("Name für OpenSCAD")}
              <span className="name-input">
                <input value={name} onChange={(e) => setName(suggestName(e.target.value) || "")} />
                <code>{photo ? ".jpg" : vector ? ".svg" : ".stl"}</code>
              </span>
            </label>
            <fieldset className="origin">
              <legend>{photo ? t("Was zeigt das Foto?") : t("Herkunft der Datei")}</legend>
              <label>
                <input type="radio" checked={origin === "eigen"} onChange={() => setOrigin("eigen")} />
                {photo ? (
                  <span>
                    {rich("<b>Eigenes / neutrales Motiv</b> – z. B. eigene Skizze, eigenes Teil, Gerät oder Einbauort, für den etwas Passendes gebaut werden soll")}
                  </span>
                ) : (
                  <span>
                    {rich("<b>Eigene Datei</b> – selbst konstruiert oder mit Gewerbelizenz; Ergebnis darf verkauft werden")}
                  </span>
                )}
              </label>
              <label>
                <input type="radio" checked={origin === "fremd"} onChange={() => setOrigin("fremd")} />
                {photo ? (
                  <span>
                    {rich("<b>Fremdes Design – nur privat</b> – das Foto zeigt ein Produkt oder Modell, das nachgebaut werden soll; das Modell wird als „nur privat“ markiert")}
                  </span>
                ) : (
                  <span>
                    {rich("<b>Fremde Datei – nur privat</b> – z. B. aus dem Internet ohne Gewerbelizenz; das Modell wird als „nur privat“ markiert")}
                  </span>
                )}
              </label>
            </fieldset>
            {!photo && !vector && !adding && (
              <label className="checkbox">
                <input type="checkbox" checked={center} onChange={(e) => setCenter(e.target.checked)} />
                {t("Auf dem Druckbett zentrieren (empfohlen)")}
              </label>
            )}
          </div>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button onClick={onCancel}>{t("Abbrechen")}</button>
          <button className="primary" disabled={!parsed || !origin || !name || busy} onClick={() => void upload()}>
            {busy ? t("Lade hoch …") : adding ? t("Hochladen und hinzufügen") : t("Hochladen")}
          </button>
        </div>
      </div>
    </div>
  );
}
