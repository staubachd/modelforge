// Konzeptphase: gemeinsame Texte für Chat und Dialog „Neues Modell“.

/** Startauftrag der Konzeptphase (Knopf im leeren Chat und automatisch nach dem geführten Briefing). */
export const CONCEPT_START =
  "Bitte starte mit der Konzeptphase: Stell mir die wichtigsten Rückfragen zum Briefing und schlag mir danach 2–3 verschiedene Entwürfe zur Auswahl vor.";

/** Sitzungsspeicher-Schlüssel: Auftrag, den die Projektansicht beim ersten Öffnen selbst abschickt. */
export const startKey = (projectId: number) => `mf-start-${projectId}`;
