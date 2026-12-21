// Motive für das Werkzeug „Anlass-Motive“: einfarbige Emoji aus der Schrift Noto Emoji (SIL Open Font License),
// nach Anlässen sortiert. OpenSCAD setzt sie mit text() – Umriss per fill(), Details als Linien.
// Jedes Motiv ist ein einzelnes Zeichen ohne Variantenwähler (U+FE0F); geprüft, dass die Schrift es enthält.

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
    label: "Weihnachten",
    colors: { base: "#C62828", motif: "#F5F5F5" },
    motifs: [
      m("🎄", "Tannenbaum"), m("⭐", "Stern"), m("🌟", "Leuchtstern"), m("🎅", "Weihnachtsmann"), m("🦌", "Rentier"),
      m("⛄", "Schneemann"), m("❄", "Schneeflocke"), m("🔔", "Glocke"), m("🎁", "Geschenk"), m("🕯", "Kerze"),
      m("👼", "Engel"), m("🍪", "Keks"), m("🧦", "Socke"), m("🎀", "Schleife"),
    ],
  },
  ostern: {
    label: "Ostern",
    colors: { base: "#F4A6C6", motif: "#FFFFFF" },
    motifs: [
      m("🐰", "Hasenkopf"), m("🐇", "Hase"), m("🐣", "Küken im Ei"), m("🐥", "Küken"), m("🥚", "Ei"), m("🌷", "Tulpe"),
      m("🐑", "Lamm"), m("🌼", "Blüte"), m("🧺", "Korb"), m("🦋", "Schmetterling"),
    ],
  },
  herbst: {
    label: "Herbst",
    colors: { base: "#E67E22", motif: "#5D4037" },
    motifs: [
      m("🍂", "Laub"), m("🍁", "Ahornblatt"), m("🎃", "Kürbis"), m("🦔", "Igel"), m("🍄", "Pilz"), m("🌰", "Kastanie"),
      m("🦉", "Eule"), m("🦊", "Fuchs"), m("🍎", "Apfel"), m("🐿", "Eichhörnchen"), m("🌻", "Sonnenblume"),
    ],
  },
  halloween: {
    label: "Halloween",
    colors: { base: "#1F1F1F", motif: "#F97316" },
    motifs: [m("🎃", "Kürbis"), m("👻", "Gespenst"), m("🦇", "Fledermaus"), m("🕷", "Spinne"), m("🕸", "Spinnennetz"), m("💀", "Totenkopf"), m("🍬", "Bonbon")],
  },
  geburtstag: {
    label: "Geburtstag",
    colors: { base: "#3B82F6", motif: "#FACC15" },
    motifs: [m("🎂", "Torte"), m("🧁", "Muffin"), m("🎈", "Luftballon"), m("🎉", "Konfetti"), m("🎁", "Geschenk"), m("👑", "Krone"), m("🥳", "Partygesicht"), m("⭐", "Stern")],
  },
  geburt: {
    label: "Geburt & Baby",
    colors: { base: "#93C5FD", motif: "#FFFFFF" },
    motifs: [
      m("👶", "Baby"), m("🍼", "Fläschchen"), m("🧸", "Teddy"), m("👣", "Füßchen"), m("🐘", "Elefant"), m("🌙", "Mond"),
      m("🐣", "Küken"), m("🦆", "Ente"), m("⭐", "Stern"), m("🧷", "Sicherheitsnadel"),
    ],
  },
  liebe: {
    label: "Liebe & Hochzeit",
    colors: { base: "#E11D48", motif: "#FFFFFF" },
    motifs: [m("❤", "Herz"), m("💕", "Zwei Herzen"), m("💍", "Ring"), m("🕊", "Taube"), m("🌹", "Rose"), m("💐", "Blumenstrauß"), m("💌", "Liebesbrief"), m("🥂", "Sektgläser")],
  },
  schule: {
    label: "Einschulung",
    colors: { base: "#FACC15", motif: "#1F2937" },
    motifs: [m("🎒", "Schulranzen"), m("✏", "Stift"), m("📚", "Bücher"), m("🍎", "Apfel"), m("🖍", "Wachsmalstift"), m("🎓", "Doktorhut")],
  },
  sommer: {
    label: "Sommer",
    colors: { base: "#38BDF8", motif: "#FDE047" },
    motifs: [m("☀", "Sonne"), m("🌊", "Welle"), m("🐚", "Muschel"), m("⛱", "Sonnenschirm"), m("🍦", "Eis"), m("🍉", "Melone"), m("🐠", "Fisch"), m("⚓", "Anker")],
  },
  tiere: {
    label: "Tiere",
    colors: { base: "#F59E0B", motif: "#3F2A14" },
    motifs: [
      m("🐶", "Hund"), m("🐱", "Katze"), m("🦊", "Fuchs"), m("🐻", "Bär"), m("🐼", "Panda"), m("🦄", "Einhorn"), m("🐴", "Pferd"),
      m("🐸", "Frosch"), m("🐢", "Schildkröte"), m("🦁", "Löwe"), m("🐧", "Pinguin"), m("🦕", "Dino"),
    ],
  },
  hobby: {
    label: "Hobby & Sport",
    colors: { base: "#16A34A", motif: "#FFFFFF" },
    motifs: [m("⚽", "Fußball"), m("🏀", "Basketball"), m("🎸", "Gitarre"), m("🎨", "Malen"), m("🚀", "Rakete"), m("🚗", "Auto"), m("🚂", "Lok"), m("✈", "Flugzeug"), m("🏰", "Burg")],
  },
};

/** Alle Motive einmal (für Prüfungen und die KI-Auswahl). */
export const ALL_MOTIFS: Motif[] = [...new Map(Object.values(OCCASIONS).flatMap((o) => o.motifs).map((x) => [x.char, x])).values()];

/** Variantenwähler und Leerraum entfernen – Noto Emoji braucht sie nicht, OpenSCAD würde sie als leere Zeichen setzen. */
export const cleanMotif = (s: string) => s.replace(/[︎️\s]/g, "");
