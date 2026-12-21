// Noto Emoji im Browser (Motivkatalog, Vorschaukarte) – dieselbe Datei, die OpenSCAD zum Rendern bekommt.
import motifFontUrl from "../assets/fonts/NotoEmoji.ttf?url";

/** Eigener Familienname, damit der Browser die mitgelieferte Datei nimmt und nicht ein farbiges System-Emoji. */
export const MOTIF_CSS_FONT = "ModelForge Noto Emoji";

let loaded: Promise<void> | null = null;

export function loadMotifFont() {
  return (loaded ??= new FontFace(MOTIF_CSS_FONT, `url(${motifFontUrl})`)
    .load()
    .then((f) => void document.fonts.add(f))
    .catch(() => undefined));
}
