// Übersetzung der Oberfläche. Der deutsche Text ist zugleich der Schlüssel: t("Speichern") liefert ihn auf Deutsch
// unverändert und schlägt ihn sonst im Wörterbuch nach. `npm run i18n:check` meldet fehlende und überflüssige Einträge.
//
// Zwei Wege:
// - t() / tn() / rich() für Texte, die im Code der Oberfläche stehen.
// - tx() für Texte, die auf Deutsch gespeichert oder erzeugt werden (Meldungen des Servers, Versionsnotizen,
//   Regler-Beschreibungen im OpenSCAD-Code). Unbekanntes – z. B. alles, was Nutzer oder Claude schreiben – bleibt, wie es ist.
import { Fragment, createElement, type ReactNode } from "react";
import { ro } from "./ro";
import { STORED } from "./stored";

export type Lang = "de" | "ro";
/** Ein Text oder – wenn `{n}` gebeugt werden muss – die Formen für 2–19 und ab 20 („20 de modele“). */
export type Entry = string | readonly [few: string, many: string];
export type Dict = Record<string, Entry>;
type Vars = Record<string, string | number | null | undefined>;

export const LANGUAGES: { key: Lang; label: string }[] = [
  { key: "de", label: "Deutsch" },
  { key: "ro", label: "Română" },
];
const DICTS: Record<Lang, Dict | null> = { de: null, ro };
const LOCALES: Record<Lang, string> = { de: "de-DE", ro: "ro-RO" };

const KEY = "mf-lang";
export const isLang = (s: unknown): s is Lang => LANGUAGES.some((l) => l.key === s);

function load(): Lang {
  try {
    const s = localStorage.getItem(KEY);
    return isLang(s) ? s : "de";
  } catch {
    return "de";
  }
}

let current: Lang = load();
export const lang = () => current;
/** Für toLocaleString() – Zahlen und Datumsangaben in der gewählten Sprache. */
export const locale = () => LOCALES[current];
if (typeof document !== "undefined") document.documentElement.lang = current;

/**
 * Sprache wechseln. Viele Texte stehen in Konstanten, die beim Laden entstehen – darum wird die Seite neu geladen.
 * Gibt false zurück, wenn die Sprache schon stimmt (oder sich nicht merken lässt, sonst gäbe es eine Endlosschleife).
 */
export function switchLang(next: Lang): boolean {
  if (next === current) return false;
  try {
    localStorage.setItem(KEY, next);
    if (localStorage.getItem(KEY) !== next) return false;
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** Nur für das Prüfskript: Sprache ohne Neuladen setzen. */
export const setLangForCheck = (l: Lang) => void (current = l);

const lookup = (key: string): Entry | undefined => {
  const d = DICTS[current];
  return d && Object.hasOwn(d, key) ? d[key] : undefined;
};

function pick(e: Entry, n: unknown): string {
  if (typeof e === "string") return e;
  return new Intl.PluralRules(LOCALES[current]).select(Number(n)) === "other" ? e[1] : e[0];
}

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? "") : m)) : s);

/** Übersetzt `text`; `{name}` wird durch `vars.name` ersetzt. */
export function t(text: string, vars?: Vars): string {
  const e = lookup(text);
  return fill(e === undefined ? text : pick(e, vars?.n), vars);
}

/** Einzahl/Mehrzahl nach `n`; `{n}` steht in beiden Texten für die Zahl (oder für `vars.n`, z. B. mit Tausenderpunkten). */
export function tn(n: number, one: string, other: string, vars?: Vars): string {
  const key = n === 1 ? one : other;
  const e = lookup(key);
  return fill(e === undefined ? key : pick(e, n), { n, ...vars });
}

const TAGS: Record<string, string> = { b: "strong", em: "em", code: "code" };

/** Wie t(), aber mit <b>, <em>, <code> im Text und React-Elementen als Werten. */
export function rich(text: string, vars: Record<string, ReactNode> = {}): ReactNode {
  const e = lookup(text);
  const src = e === undefined ? text : pick(e, vars.n);
  const nodes = (s: string): ReactNode[] =>
    s
      .split(/(<(?:b|em|code)>.*?<\/(?:b|em|code)>|\{\w+\})/gs)
      .filter(Boolean)
      .map((part, i) => {
        const tag = part.match(/^<(b|em|code)>(.*)<\/\1>$/s);
        if (tag) return createElement(TAGS[tag[1]], { key: i }, ...nodes(tag[2]));
        const v = part.match(/^\{(\w+)\}$/);
        return v && v[1] in vars ? createElement(Fragment, { key: i }, vars[v[1]]) : part;
      });
  return createElement(Fragment, null, ...nodes(src));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Vorlagen mit Platzhaltern als Suchmuster, z. B. „Version {nr} gespeichert – {detail}“. */
const PATTERNS = STORED.filter((s) => s.includes("{")).map((text) => ({
  text,
  names: [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
  re: new RegExp(`^${text.split(/\{\w+\}/).map(escapeRe).join("(.+?)")}$`, "s"),
}));
/** Diese Platzhalter enthalten selbst wieder Meldungen der App, die übrigen sind Namen, Zahlen und Titel. */
const NESTED = new Set(["detail", "input", "output", "tool"]);

/** Übersetzt einen auf Deutsch gespeicherten oder erzeugten Text; Unbekanntes bleibt unverändert. */
export function tx(text: string): string;
export function tx(text: string | null | undefined): string | null | undefined;
export function tx(text: string | null | undefined) {
  if (!text || !DICTS[current]) return text;
  if (lookup(text) !== undefined) return t(text);
  for (const p of PATTERNS) {
    const m = text.match(p.re);
    if (m) return t(p.text, Object.fromEntries(p.names.map((k, i) => [k, NESTED.has(k) ? tx(m[i + 1]) : m[i + 1]])));
  }
  return text;
}

/** true, wenn tx() den Text kennt – auch dann, wenn er in beiden Sprachen gleich lautet („Text“). Auf Deutsch immer false. */
export const isTranslated = (text: string) => lookup(text) !== undefined || tx(text) !== text;
