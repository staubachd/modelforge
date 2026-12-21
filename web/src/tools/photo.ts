// Foto einlesen (Lithophan): verkleinern, Helligkeit je Bildpunkt und ein JPEG für Vorschau und Referenz.
import type { LithoImage } from "./lithophane";
import { imageBitmap } from "./svg";
import { t } from "../i18n";

export interface Photo {
  id: number;
  name: string;
  image: LithoImage;
  /** Verkleinertes JPEG (base64, ohne Präfix) – Vorschau und Referenz im Projekt. */
  jpeg: string;
}

/** `maxSide`: längste Bildseite nach dem Einlesen. */
export async function readPhoto(file: File, id: number, maxSide: number): Promise<Photo> {
  const bmp = await imageBitmap(file, maxSide).catch(() => {
    throw new Error(t("Das Bild lässt sich nicht lesen – bitte JPG, PNG, WebP oder SVG verwenden."));
  });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(2, Math.round(bmp.width * scale)), h = Math.max(2, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // transparente Flächen gelten als hell
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const px = ctx.getImageData(0, 0, w, h).data;
  const data = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) data[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
  const jpeg = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
  return { id, name: file.name, image: { width: w, height: h, data }, jpeg };
}
