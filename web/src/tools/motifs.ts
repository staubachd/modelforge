// Motive für das Werkzeug „Anlass-Motive“: einfarbige Emoji aus der Schrift Noto Emoji (SIL Open Font License),
// nach Anlässen sortiert. OpenSCAD setzt sie mit text() – Umriss per fill(), Details als Linien.
// Jedes Motiv ist ein einzelnes Zeichen ohne Variantenwähler (U+FE0F); geprüft, dass die Schrift es enthält.
import { t } from "../i18n";

export const MOTIF_FONT = "Noto Emoji";

export interface Motif {
  char: string;
  label: string;
}

export interface Occasion {
  label: string;
  /** Passende Farben: Basis und Motivlinien. */
  colors: { base: string; motif: string };
  motifs: Motif[];
}

const m = (char: string, label: string): Motif => ({ char, label });

export const OCCASIONS: Record<string, Occasion> = {
  weihnachten: {
    label: t("Weihnachten"),
    colors: { base: "#C62828", motif: "#F5F5F5" },
    motifs: [
      m("🎄", t("Tannenbaum")), m("⭐", t("Stern")), m("🌟", t("Leuchtstern")), m("🎅", t("Weihnachtsmann")), m("🦌", t("Rentier")),
      m("⛄", t("Schneemann")), m("❄", t("Schneeflocke")), m("🔔", t("Glocke")), m("🎁", t("Geschenk")), m("🕯", t("Kerze")),
      m("👼", t("Engel")), m("🍪", t("Keks")), m("🧦", t("Socke")), m("🎀", t("Schleife")),
    ],
  },
  ostern: {
    label: t("Ostern"),
    colors: { base: "#F4A6C6", motif: "#FFFFFF" },
    motifs: [
      m("🐰", t("Hasenkopf")), m("🐇", t("Hase")), m("🐣", t("Küken im Ei")), m("🐥", t("Küken")), m("🥚", t("Ei")), m("🌷", t("Tulpe")),
      m("🐑", t("Lamm")), m("🌼", t("Blüte")), m("🧺", t("Korb")), m("🦋", t("Schmetterling")),
    ],
  },
  herbst: {
    label: t("Herbst"),
    colors: { base: "#E67E22", motif: "#5D4037" },
    motifs: [
      m("🍂", t("Laub")), m("🍁", t("Ahornblatt")), m("🎃", t("Kürbis")), m("🦔", t("Igel")), m("🍄", t("Pilz")), m("🌰", t("Kastanie")),
      m("🦉", t("Eule")), m("🦊", t("Fuchs")), m("🍎", t("Apfel")), m("🐿", t("Eichhörnchen")), m("🌻", t("Sonnenblume")),
    ],
  },
  halloween: {
    label: t("Halloween"),
    colors: { base: "#1F1F1F", motif: "#F97316" },
    motifs: [m("🎃", t("Kürbis")), m("👻", t("Gespenst")), m("🦇", t("Fledermaus")), m("🕷", t("Spinne")), m("🕸", t("Spinnennetz")), m("💀", t("Totenkopf")), m("🍬", t("Bonbon"))],
  },
  geburtstag: {
    label: t("Geburtstag"),
    colors: { base: "#3B82F6", motif: "#FACC15" },
    motifs: [m("🎂", t("Torte")), m("🧁", t("Muffin")), m("🎈", t("Luftballon")), m("🎉", t("Konfetti")), m("🎁", t("Geschenk")), m("👑", t("Krone")), m("🥳", t("Partygesicht")), m("⭐", t("Stern"))],
  },
  geburt: {
    label: t("Geburt & Baby"),
    colors: { base: "#93C5FD", motif: "#FFFFFF" },
    motifs: [
      m("👶", t("Baby")), m("🍼", t("Fläschchen")), m("🧸", t("Teddy")), m("👣", t("Füßchen")), m("🐘", t("Elefant")), m("🌙", t("Mond")),
      m("🐣", t("Küken")), m("🦆", t("Ente")), m("⭐", t("Stern")), m("🧷", t("Sicherheitsnadel")),
    ],
  },
  liebe: {
    label: t("Liebe & Hochzeit"),
    colors: { base: "#E11D48", motif: "#FFFFFF" },
    motifs: [m("❤", t("Herz")), m("💕", t("Zwei Herzen")), m("💍", t("Ring")), m("🕊", t("Taube")), m("🌹", t("Rose")), m("💐", t("Blumenstrauß")), m("💌", t("Liebesbrief")), m("🥂", t("Sektgläser"))],
  },
  schule: {
    label: t("Einschulung"),
    colors: { base: "#FACC15", motif: "#1F2937" },
    motifs: [m("🎒", t("Schulranzen")), m("✏", t("Stift")), m("📚", t("Bücher")), m("🍎", t("Apfel")), m("🖍", t("Wachsmalstift")), m("🎓", t("Doktorhut"))],
  },
  sommer: {
    label: t("Sommer"),
    colors: { base: "#38BDF8", motif: "#FDE047" },
    motifs: [m("☀", t("Sonne")), m("🌊", t("Welle")), m("🐚", t("Muschel")), m("⛱", t("Sonnenschirm")), m("🍦", t("Eis")), m("🍉", t("Melone")), m("🐠", t("Fisch")), m("⚓", t("Anker"))],
  },
  tiere: {
    label: t("Tiere"),
    colors: { base: "#F59E0B", motif: "#3F2A14" },
    motifs: [
      m("🐶", t("Hund")), m("🐱", t("Katze")), m("🦊", t("Fuchs")), m("🐻", t("Bär")), m("🐼", t("Panda")), m("🦄", t("Einhorn")), m("🐴", t("Pferd")),
      m("🐸", t("Frosch")), m("🐢", t("Schildkröte")), m("🦁", t("Löwe")), m("🐧", t("Pinguin")), m("🦕", t("Dino")),
    ],
  },
  hobby: {
    label: t("Hobby & Sport"),
    colors: { base: "#16A34A", motif: "#FFFFFF" },
    motifs: [m("⚽", t("Fußball")), m("🏀", t("Basketball")), m("🎸", t("Gitarre")), m("🎨", t("Malen")), m("🚀", t("Rakete")), m("🚗", t("Auto")), m("🚂", t("Lok")), m("✈", t("Flugzeug")), m("🏰", t("Burg"))],
  },
};

/** Alle Motive einmal (für Prüfungen und die KI-Auswahl). */
export const ALL_MOTIFS: Motif[] = [...new Map(Object.values(OCCASIONS).flatMap((o) => o.motifs).map((x) => [x.char, x])).values()];

/** Variantenwähler und Leerraum entfernen – Noto Emoji braucht sie nicht, OpenSCAD würde sie als leere Zeichen setzen. */
export const cleanMotif = (s: string) => s.replace(/[︎️\s]/g, "");
