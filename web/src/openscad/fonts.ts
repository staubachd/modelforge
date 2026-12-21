import { api, type CustomFont } from "../api";
import { BUNDLED_FONTS } from "./bundledFonts";

// Hochgeladene Schriften: Liste und Dateien werden nur einmal geladen und gemerkt. Beim Rendern
// kommen nur die Schriften mit, deren Familienname im Code vorkommt.

let list: Promise<CustomFont[]> | null = null;
const files = new Map<number, Promise<Uint8Array>>();

export function customFonts(): Promise<CustomFont[]> {
  return (list ??= api.fonts().catch(() => {
    list = null; // beim nächsten Mal erneut versuchen
    return [];
  }));
}

/** Nach Hochladen/Löschen aufrufen. */
export function invalidateFonts() {
  list = null;
}

function fontBytes(id: number) {
  let p = files.get(id);
  if (!p) {
    p = api.fontFile(id);
    files.set(id, p);
    p.catch(() => files.delete(id));
  }
  return p;
}

// Mitgelieferte Schriften: URL je Datei (Vite legt sie als Assets ab), Bytes werden beim ersten Gebrauch geladen.
const bundledUrls = import.meta.glob("../assets/fonts/*.ttf", { query: "?url", import: "default", eager: true }) as Record<string, string>;
const bundledFiles = new Map<string, Promise<Uint8Array>>();

function bundledBytes(file: string) {
  let p = bundledFiles.get(file);
  if (!p) {
    const url = bundledUrls[`../assets/fonts/${file}`];
    p = url ? fetch(url).then(async (r) => new Uint8Array(await r.arrayBuffer())) : Promise.reject(new Error(`Schrift ${file} fehlt`));
    bundledFiles.set(file, p);
    p.catch(() => bundledFiles.delete(file));
  }
  return p;
}

/**
 * Schriftdateien für den OpenSCAD-Worker: landen in dessen Schriftordner `/fonts`. Mitgelieferte Schriften
 * nur, wenn ihr Name als Zeichenkette im Code steht (nicht bloß in einer Auswahlliste im Kommentar).
 */
export async function fontFilesFor(code: string): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  for (const f of BUNDLED_FONTS)
    if (code.includes(`"${f.family}"`) || code.includes(`"${f.family}:`)) out[`fonts/${f.file}`] = await bundledBytes(f.file);
  for (const f of await customFonts()) if (code.includes(f.family)) out[`fonts/${f.fileName}`] = await fontBytes(f.id);
  return out;
}
