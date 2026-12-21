// Zeilenweiser Vergleich zweier Texte (längste gemeinsame Teilfolge). Für SCAD-Dateien mit
// einigen hundert bis wenigen tausend Zeilen schnell genug – keine Bibliothek nötig.

export interface DiffLine {
  type: "same" | "add" | "del";
  text: string;
  /** Zeilennummer im alten Text (1-basiert) */
  a?: number;
  /** Zeilennummer im neuen Text (1-basiert) */
  b?: number;
}

/** Oberhalb dieser Tabellengröße (Zeilen alt × neu) wird nur grob verglichen. */
const MAX_CELLS = 16_000_000;

export function diffLines(oldText: string, newText: string): DiffLine[] {
  const A = oldText.replace(/\r\n/g, "\n").split("\n");
  const B = newText.replace(/\r\n/g, "\n").split("\n");
  const out: DiffLine[] = [];

  // Gleicher Anfang und gleiches Ende brauchen keine Tabelle.
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length, endB = B.length;
  while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
    endA--;
    endB--;
  }
  for (let i = 0; i < start; i++) out.push({ type: "same", text: A[i], a: i + 1, b: i + 1 });

  const n = endA - start, m = endB - start;
  if (n * m > MAX_CELLS) {
    for (let i = start; i < endA; i++) out.push({ type: "del", text: A[i], a: i + 1 });
    for (let j = start; j < endB; j++) out.push({ type: "add", text: B[j], b: j + 1 });
  } else {
    // lcs[i][j] = Länge der gemeinsamen Teilfolge von A[start+i..] und B[start+j..]
    const w = m + 1;
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        lcs[i * w + j] = A[start + i] === B[start + j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && A[start + i] === B[start + j]) {
        out.push({ type: "same", text: A[start + i], a: start + i + 1, b: start + j + 1 });
        i++;
        j++;
      } else if (j >= m || (i < n && lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) {
        out.push({ type: "del", text: A[start + i], a: start + i + 1 });
        i++;
      } else {
        out.push({ type: "add", text: B[start + j], b: start + j + 1 });
        j++;
      }
    }
  }

  for (let k = 0; k < A.length - endA; k++) out.push({ type: "same", text: A[endA + k], a: endA + k + 1, b: endB + k + 1 });
  return out;
}
