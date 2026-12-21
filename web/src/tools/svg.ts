// SVG-Dateien: als Vektor-Referenz einlesen (OpenSCAD bindet sie per import() als 2D-Form ein) und als Bild darstellen.
// createImageBitmap kann SVG-Dateien nicht direkt dekodieren – sie werden über ein <img> auf ein Canvas gezeichnet.
import { computeStats, renderModel, type ModelStats } from "../openscad/render";
import { REF_VIEWS, snapshots } from "../openscad/snapshot";
import { t } from "../i18n";

export const MAX_SVG_MB = 10;

export const isSvgFile = (f: File) => f.type === "image/svg+xml" || /\.svg$/i.test(f.name);

function parseSvg(text: string) {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const root = doc.documentElement;
  if (doc.querySelector("parsererror") || root.nodeName.toLowerCase() !== "svg") throw new Error(t("Das ist keine gültige SVG-Datei."));
  return { doc, root };
}

/** Seitenverhältnis aus viewBox oder width/height (Einheiten egal), sonst quadratisch. */
function aspect(root: Element) {
  const vb = (root.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return vb[2] / vb[3];
  const w = parseFloat(root.getAttribute("width") ?? ""), h = parseFloat(root.getAttribute("height") ?? "");
  return w > 0 && h > 0 ? w / h : 1;
}

/** SVG-Text als Bild (längste Seite `maxSide` Pixel, weißer Hintergrund). */
export async function svgBitmap(text: string, maxSide: number): Promise<ImageBitmap> {
  const { root } = parseSvg(text);
  const a = aspect(root);
  const w = Math.max(2, Math.round(a >= 1 ? maxSide : maxSide * a));
  const h = Math.max(2, Math.round(a >= 1 ? maxSide / a : maxSide));
  // Feste Pixelgröße setzen – ohne width/height zeichnen manche Browser SVGs gar nicht oder winzig.
  if (!root.getAttribute("viewBox")) {
    const ow = parseFloat(root.getAttribute("width") ?? ""), oh = parseFloat(root.getAttribute("height") ?? "");
    if (ow > 0 && oh > 0) root.setAttribute("viewBox", `0 0 ${ow} ${oh}`);
  }
  root.setAttribute("width", String(w));
  root.setAttribute("height", String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error(t("Der Browser kann diese SVG-Datei nicht darstellen."));
    });
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return await createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Bilddatei dekodieren; SVG über den Umweg Canvas. */
export async function imageBitmap(file: File, maxSide = 2048): Promise<ImageBitmap> {
  if (isSvgFile(file)) return svgBitmap(await file.text(), maxSide);
  return createImageBitmap(file, { imageOrientation: "from-image" });
}

export interface SvgRef {
  svg: string;
  /** PNG (base64) der Zeichnung – Vorschaubild. */
  preview: string;
  /** PNG (base64) der Draufsicht auf das, was OpenSCAD daraus macht (maßstäblich, 10-mm-Raster). */
  topView: string;
  /** 2D-Maße in mm, so wie `import("…svg")` die Form ohne center platziert. */
  stats: ModelStats;
  /** Hinweise auf Inhalte, die OpenSCAD nicht übernimmt. */
  warnings: string[];
}

/** SVG einlesen, prüfen und mit OpenSCAD vermessen. */
export async function readSvg(file: File): Promise<SvgRef> {
  if (file.size > MAX_SVG_MB * 1024 * 1024) throw new Error(t("Die SVG-Datei ist größer als {MAX_SVG_MB} MB.", { MAX_SVG_MB }));
  const svg = await file.text();
  const { doc } = parseSvg(svg);
  const warnings: string[] = [];
  if (doc.querySelector("text, tspan"))
    warnings.push(t("Enthält Text – OpenSCAD übernimmt nur Formen. Text vorher in Pfade umwandeln (z. B. Inkscape: Pfad → Objekt in Pfad umwandeln)."));
  if (doc.querySelector("image")) warnings.push(t("Enthält eingebettete Rasterbilder – die übernimmt OpenSCAD nicht."));

  const bmp = await svgBitmap(svg, 1024);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0);
  bmp.close();
  const preview = canvas.toDataURL("image/png").split(",")[1];

  // Genau so, wie Claude die Datei später einbindet. Der Kommentar macht den Auftrag eindeutig
  // (der Render-Zwischenspeicher unterscheidet Dateien nur nach Name und Größe).
  const r = await renderModel(
    `// ${Math.random()}\nlinear_extrude(height = 1) import("vorlage.svg");`,
    { "vorlage.svg": new TextEncoder().encode(svg) },
    [100000, 100000, 100000],
    { background: true },
  );
  if (!r.ok || !r.parts.length)
    throw new Error(
      r.error === "Das Modell ist leer."
        ? t("OpenSCAD findet in der SVG-Datei keine Flächen (nur Text, Rasterbilder oder offene Linien ohne Füllung?).")
        : t("OpenSCAD kann die SVG-Datei nicht einlesen: {error}", { error: r.error ?? t("unbekannter Fehler") }),
    );
  const st = computeStats(r.parts.map((p) => p.geometry));
  const stats: ModelStats = { ...st, size: st.size.slice(0, 2), min: st.min.slice(0, 2), max: st.max.slice(0, 2), volume: 0, area: st.volume };
  const topView = snapshots(r.parts.map((p) => ({ geometry: p.geometry, color: "#9AA4AF" })), [REF_VIEWS[2]])[0];
  return { svg, preview, topView, stats, warnings };
}
