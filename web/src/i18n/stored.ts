// Deutsche Texte, die nicht in der Oberfläche stehen, sondern gespeichert oder vom Server bzw. beim Rendern erzeugt werden.
// Sie bleiben in Datenbank und Code deutsch; tx() übersetzt sie beim Anzeigen – dadurch auch bei alten Modellen.
// Reihenfolge zählt: Speziellere Vorlagen stehen vor allgemeineren. Feste Meldungen des Servers (error: "…", setStatus)
// brauchen hier keinen Eintrag, nur eine Übersetzung – `npm run i18n:check` findet sie im Quelltext.
export const STORED: string[] = [
  // Ereignisse im Chat (server/agent.ts, projects.ts, refs.ts)
  "Renderfehler: {detail}",
  "Version {nr} gespeichert – {detail}",
  "{n} Druckobjekte auf {plates} Platten",
  "{n} Druckobjekte",
  "Auftrag beendet · {input} Eingabe-, {output} Ausgabe-Token · ≈ {cost} $ API-Gegenwert · {s} s",
  "Auftrag beendet · {input} Eingabe-, {output} Ausgabe-Token · {s} s",
  "{num} Mio.",
  "Kopie von „{title}“, Version {nr}",
  "Kopie von „{title}“ (noch ohne Version)",
  "Foto hochgeladen: {original} → {name} (fremd – nur privat)",
  "Foto hochgeladen: {original} → {name}",
  "SVG-Grafik hochgeladen: {original} → {name} (fremd – nur privat)",
  "SVG-Grafik hochgeladen: {original} → {name}",
  "Datei hochgeladen: {original} → {name} (fremd – nur privat)",
  "Datei hochgeladen: {original} → {name}",
  "Neues Gespräch – Claude startet beim nächsten Auftrag ohne den bisherigen Verlauf (mit Briefing, Dateiliste und aktuellem Code).",
  "Abgebrochen.",
  "Claude hat abgebrochen ({reason}).",
  "Claude hat die maximale Anzahl an Arbeitsschritten erreicht – bitte mit einer kurzen Nachricht fortsetzen lassen.",
  "Claude-Anmeldung fehlgeschlagen. Bitte CLAUDE_CODE_OAUTH_TOKEN in der .env prüfen (am PC „claude setup-token“ ausführen) und den Server neu starten.",
  "Claude denkt nach …",
  "Fehler: {detail}",

  // Fehlermeldungen des Servers mit Namen darin
  "Claude arbeitet gerade an „{title}“ – erst abbrechen.",
  "„{font}“ ist bereits vorhanden.",
  "Claude-Anmeldung fehlgeschlagen – CLAUDE_CODE_OAUTH_TOKEN in der .env prüfen.",
  "Claudes Vorschlag war unvollständig – bitte noch einmal versuchen.",
  "Vorschlag fehlgeschlagen: {detail}",

  // Rendern (web/src/openscad/render.ts, worker.ts, fonts.ts)
  "Teil „{name}“: {detail}",
  "Das Modell ist leer.",
  "Rendern nach {s} s abgebrochen (zu aufwendig?).",
  "OpenSCAD-Worker abgestürzt: {detail}",
  "OpenSCAD beendet mit Code {code}",
  "Interner OpenSCAD-Fehler: {detail}",
  "Schrift {file} fehlt",
  "unbekannt",
  "Unbekannter Fehler",

  // Versionsnotizen
  "Erstellt mit dem Werkzeug „{tool}“",
  "Erstellt mit dem Namensschild-Assistenten",
  "Importiert aus {file}",
  "Datei hinzugefügt: {file}",
  "Manuell angepasst (Regler/Editor)",

  // Regler-Gruppen und Teile importierter Modelle (tools/importModel.ts)
  "Datei: {name}",
  "Parameter",
  "Modell",
  "Teil {nr}",
  "Stück {nr}",
  "Objekt {nr}",
  "Platte {nr}",
];
