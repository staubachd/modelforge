// Mitgelieferte Schriften (Google Fonts, SIL Open Font License – Lizenztexte in web/public/schriften-lizenzen.txt).
// Je Familie genau ein Schnitt, damit font="Familie" in OpenSCAD eindeutig diesen Schnitt trifft.
// Die Liste steht zusätzlich im Systemprompt (server/prompt.ts) – dort mitpflegen.

export interface BundledFont {
  family: string;
  file: string;
  /** Wofür sich die Schrift vor allem eignet; „symbol“ = Motive (Emoji), keine Textschrift. */
  kind: "letter" | "name" | "symbol";
}

export const BUNDLED_FONTS: BundledFont[] = [
  { family: "Crimson Pro", file: "CrimsonPro-Bold.ttf", kind: "letter" },
  { family: "Playfair Display", file: "PlayfairDisplay-Bold.ttf", kind: "letter" },
  { family: "Montserrat", file: "Montserrat-Black.ttf", kind: "letter" },
  { family: "Fredoka", file: "Fredoka-Bold.ttf", kind: "letter" },
  { family: "Archivo Black", file: "ArchivoBlack-Regular.ttf", kind: "letter" },
  { family: "Pacifico", file: "Pacifico-Regular.ttf", kind: "name" },
  { family: "Great Vibes", file: "GreatVibes-Regular.ttf", kind: "name" },
  { family: "Dancing Script", file: "DancingScript-Bold.ttf", kind: "name" },
  { family: "Kaushan Script", file: "KaushanScript-Regular.ttf", kind: "name" },
  { family: "Lobster", file: "Lobster-Regular.ttf", kind: "name" },
  { family: "Leckerli One", file: "LeckerliOne-Regular.ttf", kind: "name" },
  { family: "Poppins SemiBold", file: "Poppins-SemiBold.ttf", kind: "name" },
  { family: "Noto Emoji", file: "NotoEmoji.ttf", kind: "symbol" },
];

/** Schriften für Text (ohne Motiv-Schriften). */
export const TEXT_FONTS = BUNDLED_FONTS.filter((f) => f.kind !== "symbol");
