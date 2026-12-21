/// <reference lib="webworker" />
// OpenSCAD (WebAssembly) im Hintergrund-Thread. Pro Render eine frische Instanz –
// callMain ist in Emscripten nicht zuverlässig mehrfach aufrufbar. Der Worker rendert
// die Teile eines Render-Auftrags und wird danach beendet (render.ts), damit die
// WASM-Speicher (bis zu mehrere hundert MB je Instanz) sofort frei werden statt erst beim GC.
import { createOpenSCAD } from "openscad-wasm-prebuilt";
import sans from "dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url";
import sansBold from "dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url";
import sansOblique from "dejavu-fonts-ttf/ttf/DejaVuSans-Oblique.ttf?url";
import sansCondBold from "dejavu-fonts-ttf/ttf/DejaVuSansCondensed-Bold.ttf?url";
import serif from "dejavu-fonts-ttf/ttf/DejaVuSerif.ttf?url";
import serifBold from "dejavu-fonts-ttf/ttf/DejaVuSerif-Bold.ttf?url";
import mono from "dejavu-fonts-ttf/ttf/DejaVuSansMono.ttf?url";

export interface WorkerRequest {
  id: number;
  code: string;
  defines?: Record<string, string>;
  /** Zusätzliche Dateien neben model.scad (Referenzen für import()). */
  files?: Record<string, Uint8Array>;
}

export interface WorkerResponse {
  id: number;
  ok: boolean;
  stl?: ArrayBuffer;
  log: string[];
  error?: string;
}

const FONT_URLS = { "DejaVuSans.ttf": sans, "DejaVuSans-Bold.ttf": sansBold, "DejaVuSans-Oblique.ttf": sansOblique,
  "DejaVuSansCondensed-Bold.ttf": sansCondBold, "DejaVuSerif.ttf": serif, "DejaVuSerif-Bold.ttf": serifBold,
  "DejaVuSansMono.ttf": mono };

let fonts: Promise<[string, Uint8Array][]> | undefined;
const loadFonts = () =>
  (fonts ??= Promise.all(
    Object.entries(FONT_URLS).map(async ([name, url]) => [name, new Uint8Array(await (await fetch(url)).arrayBuffer())] as [string, Uint8Array]),
  ));

// Schon beim Start laden – der Worker wird als Reserve vorgewärmt, bevor er einen Auftrag bekommt.
loadFonts().catch(() => undefined);

const FONTS_CONF =`<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>/fonts</dir><cachedir>/tmp/fontcache</cachedir></fontconfig>`;

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { id, code, defines, files } = e.data;
  const log: string[] = [];
  const reply = (r: Omit<WorkerResponse, "id" | "log">, transfer: Transferable[] = []) =>
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, log, ...r }, transfer);
  try {
    const fontFiles = await loadFonts();
    const inst = await createOpenSCAD({ noInitialRun: true, print: (s) => log.push(s), printErr: (s) => log.push(s) });
    const m = inst.getInstance();
    m.FS.mkdir("/fonts");
    m.FS.writeFile("/fonts/fonts.conf", FONTS_CONF);
    for (const [name, data] of fontFiles) m.FS.writeFile(`/fonts/${name}`, data);
    for (const [name, data] of Object.entries(files ?? {})) m.FS.writeFile(`/${name}`, data);
    m.FS.writeFile("/model.scad", code);
    const args = ["/model.scad", "--backend=manifold", "--export-format=binstl", "-o", "/out.stl"];
    for (const [k, v] of Object.entries(defines ?? {})) args.push("-D", `${k}=${v}`);
    const rc = m.callMain(args);
    let stl: Uint8Array | undefined;
    try {
      stl = m.FS.readFile("/out.stl", { encoding: "binary" });
    } catch {
      /* keine Ausgabe */
    }
    if (rc !== 0 || !stl) {
      // Ohne ERROR-Zeile (z. B. fehlende Importdatei) die Warnungen als Ursache melden.
      const err =
        log.filter((l) => /ERROR|error:/i.test(l)).join("\n") ||
        log.filter((l) => /WARNING/.test(l)).join("\n") ||
        `OpenSCAD beendet mit Code ${rc}`;
      return reply({ ok: false, error: /Current top level object is empty/.test(log.join("\n")) ? "Das Modell ist leer." : err });
    }
    const buf = stl.slice().buffer;
    reply({ ok: true, stl: buf }, [buf]);
  } catch (err: any) {
    reply({ ok: false, error: `Interner OpenSCAD-Fehler: ${err?.message ?? err}` });
  }
};
