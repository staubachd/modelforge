/**
 * Text in die Zwischenablage kopieren. Die moderne Clipboard-API gibt es nur über HTTPS oder
 * localhost – auf dem NAS läuft die App per http://<NAS-IP>, dort hilft der ältere Weg über ein
 * kurz eingefügtes Textfeld. Muss direkt aus einem Klick heraus aufgerufen werden.
 */
export async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // weiter mit dem älteren Weg
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
