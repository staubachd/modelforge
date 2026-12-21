import { useEffect, useMemo, useRef, useState } from "react";
import { gzipSync } from "fflate";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { api } from "../api";
import { parseParams, type ParamValue } from "../openscad/params";
import { computeStats, toBase64, type RenderOutput } from "../openscad/render";
import { REF_VIEWS, snapshots } from "../openscad/snapshot";
import {
  buildLithophane,
  DEFAULT_SETTINGS,
  DEFAULT_VALUES,
  lithoLayout,
  lithoParamSpec,
  lithoPreview,
  lithoProjectCode,
  type LithoForm,
  type LithoSettings,
} from "../tools/lithophane";
import { readPhoto, type Photo } from "../tools/photo";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { locale, t } from "../i18n";

const COLOR = "#F2F2F2";
const DEFAULTS = new Map<string, ParamValue>(Object.entries(DEFAULT_VALUES));
const FORMS: [LithoForm, string, string][] = [
  ["flach", t("Flach"), t("Bild mit Rahmen und Standfuß")],
  ["gebogen", t("Gebogen"), t("Gewölbt wie ein Bildschirm – steht von selbst")],
  ["zylinder", t("Zylinder (Lampe)"), t("Rundherum, für eine LED oder ein Teelicht im Inneren")],
];
/** Längste Bildseite nach dem Einlesen – reicht für 0,1 mm Raster bei 160 mm Breite. */
const MAX_SIDE = 1600;

const mm = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });

export default function LithophaneTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoRef = useRef(photo);
  photoRef.current = photo;

  const renderer = async (s: LithoSettings): Promise<RenderOutput> => {
    const p = photoRef.current;
    if (!p) return { ok: false, error: t("Kein Foto gewählt"), log: [], parts: [], ms: 0 };
    const t0 = performance.now();
    const mesh = buildLithophane(s, p.image);
    const geometry = new STLLoader().parse(mesh.stl);
    const stats = computeStats([geometry]);
    return { ok: true, log: [], parts: [{ name: "lithophan", label: "Lithophan", color: COLOR, object: "", stl: mesh.stl, geometry }], stats, ms: performance.now() - t0 };
  };
  const m = useToolModel<LithoSettings>({
    initial: DEFAULT_SETTINGS,
    code: lithoParamSpec,
    ready: () => !!photoRef.current,
    buildVolume,
    renderer,
    renderKey: (s) => `${photoRef.current?.id ?? 0}|${JSON.stringify(s)}`,
  });
  const { settings } = m;
  const params = useMemo(() => parseParams(m.code), [m.code]);
  const layout = useMemo(() => (photo ? lithoLayout(settings, photo.image) : null), [settings, photo]);

  // Durchlicht-Vorschau, kurz entprellt
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!photo) return;
    const timer = setTimeout(() => {
      const p = lithoPreview(settings, photo.image);
      const c = preview.current;
      if (!c) return;
      c.width = p.width;
      c.height = p.height;
      c.getContext("2d")!.putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
    }, 80);
    return () => clearTimeout(timer);
  }, [settings, photo]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setLoadError(null);
    try {
      setPhoto(await readPhoto(file, Date.now(), MAX_SIDE));
    } catch (e: any) {
      setLoadError(e.message);
    }
  };

  // Foto überall auf der Seite annehmen (auch über der 3D-Ansicht) – sonst öffnet der Browser die Datei selbst.
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    let depth = 0; // dragenter/dragleave feuern für jedes Kindelement
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
    };
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragOver(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragOver(false);
      const file = Array.from(e.dataTransfer!.files).find((f) => f.type.startsWith("image/")) ?? e.dataTransfer!.files[0];
      void chooseRef.current(file);
    };
    window.addEventListener("dragover", over, true);
    window.addEventListener("dragenter", enter, true);
    window.addEventListener("dragleave", leave, true);
    window.addEventListener("drop", drop, true);
    return () => {
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("dragenter", enter, true);
      window.removeEventListener("dragleave", leave, true);
      window.removeEventListener("drop", drop, true);
    };
  }, []);

  const setForm = (form: LithoForm) => m.commit({ ...m.settingsRef.current, form });
  const base = photo ? photo.name.replace(/\.[^.]+$/, "") : "";
  const title = t("Lithophan {name}", { name: base }).trim();
  const tooBig = !!m.out?.stats && (m.out.stats.size[0] > buildVolume[0] || m.out.stats.size[1] > buildVolume[1] || m.out.stats.size[2] > buildVolume[2]);

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={photo ? title : t("Lithophan")}
      notReady={t("Bitte ein Foto wählen – links oder einfach hierher ziehen.")}
      open={open}
      saveInfo={() => ({
        title,
        briefing:
          t("Lithophan aus dem Foto „{photo}“ ({form}): Relief, dessen Stärke der Helligkeit folgt – gegen das Licht erscheint das Bild. Erstellt mit dem Werkzeug „Lithophan“; das Relief ist als Referenzdatei eingebunden.", { photo: photo?.name, form: FORMS.find((f) => f[0] === settings.form)?.[1] }),
        note: "Erstellt mit dem Werkzeug „Lithophan“",
        prepare: async (id, r) => {
          const p = photoRef.current!;
          const part = r.parts[0];
          const fotoRef = await api.uploadRef(id, { name: "lithophan-foto.jpg", originalName: p.name, origin: "eigen", photo: p.jpeg, stats: null });
          const stlRef = await api.uploadRef(id, {
            name: "lithophan.stl",
            originalName: `${base || "lithophan"}.stl`,
            origin: "eigen",
            stl: toBase64(gzipSync(new Uint8Array(part.stl), { level: 6 })),
            gz: true,
            stats: r.stats,
            images: snapshots([{ geometry: part.geometry, color: "#9AA4AF" }], REF_VIEWS),
          });
          return lithoProjectCode(settings, lithoLayout(settings, p.image), stlRef.name, fotoRef.name, COLOR);
        },
      })}
      headNote={
        tooBig && (
          <span className="chip foreign-chip foreign-note" title={t("Das Lithophan ist größer als der Bauraum.")}>
            {t("⚠ Größer als der Bauraum – Breite bzw. Durchmesser verringern")}
          </span>
        )
      }
    >
      {dragOver && <div className="litho-drop-overlay">{t("Foto loslassen")}</div>}
      <section className={`tool-section ${dragOver ? "drop-active" : ""}`}>
        <h4>{t("Foto")}</h4>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => void choose(e.target.files?.[0])} />
        {photo ? (
          <div className="litho-photo">
            <img src={`data:image/jpeg;base64,${photo.jpeg}`} alt="" />
            <div>
              <div className="litho-name">{photo.name}</div>
              <div className="muted small">
                {t("{size} Bildpunkte", { size: `${photo.image.width} × ${photo.image.height}` })}
              </div>
              <button className="small-btn" onClick={() => fileInput.current?.click()}>
                {t("Anderes Foto …")}
              </button>
            </div>
          </div>
        ) : (
          <button className="litho-drop" onClick={() => fileInput.current?.click()}>
            {t("Foto wählen oder hierher ziehen")}
            <span className="muted small">{t("JPG, PNG oder WebP – Porträts und kontrastreiche Motive wirken am besten")}</span>
          </button>
        )}
        {loadError && <p className="tool-reason">{loadError}</p>}
      </section>

      <section className="tool-section">
        <h4>{t("Form")}</h4>
        <div className="seg">
          {FORMS.map(([form, label, hint]) => (
            <button key={form} className={settings.form === form ? "active" : ""} onClick={() => setForm(form)} title={hint}>
              {label}
            </button>
          ))}
        </div>
      </section>

      {photo && layout && (
        <section className="tool-section">
          <h4>{t("Durchlicht-Vorschau")}</h4>
          <canvas ref={preview} className="litho-preview" />
          <div className="tray-facts">
            <span className="muted">{settings.form === "zylinder" ? t("Umfang × Höhe") : t("Breite × Höhe")}</span>
            <span>
              {mm(layout.W)} × {mm(layout.H)} mm{settings.form === "zylinder" ? ` ${t("(Ø {d} mm innen)", { d: mm(layout.R * 2) })}` : ""}
            </span>
            <span className="muted">{t("Raster")}</span>
            <span>
              {layout.res.toLocaleString(locale(), { maximumFractionDigits: 2 })} mm
              {layout.res > Number(settings.values.aufloesung ?? DEFAULT_VALUES.aufloesung) + 1e-6 && ` ${t("– automatisch gröber, damit die Datei handlich bleibt")}`}
            </span>
            <span className="muted">{t("Druck")}</span>
            <span>{t("stehend, 100 % Füllung, weißes PLA")}</span>
          </div>
        </section>
      )}

      <ParamPanel
        params={params}
        defaults={DEFAULTS}
        live={m.live}
        onChange={m.onParam}
        onResetAll={() => m.commit({ ...m.settingsRef.current, values: { ...DEFAULT_VALUES } })}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note={t("Dunkle Stellen werden dick, helle dünn – gegen das Licht erscheint das Foto. Das Netz entsteht direkt im Browser; „Als Modell speichern“ legt Relief und Foto als Referenzdateien im Projekt ab.")}
      />
    </ToolPage>
  );
}
