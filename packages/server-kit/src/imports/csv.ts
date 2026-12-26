/**
 * CSV reading and writing for imports and exports (RFC 4180 plus what spreadsheet
 * apps really produce): UTF-8 with or without BOM, Excel's Windows-1252 files,
 * comma / semicolon / tab separators, quoted fields with commas, quotes and line
 * breaks, CRLF or LF line ends, and blank lines.
 */

/** Bytes → text: UTF-8 (BOM dropped), falling back to Windows-1252 for old Excel files. */
export function decodeCsv(bytes: Buffer | Uint8Array): string {
  const buf = Buffer.from(bytes);
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  const text = utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(buf) : utf8;
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** The separator used in the header line (outside quotes): , ; or tab. */
export function sniffDelimiter(text: string): string {
  let inQuotes = false;
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === "\n" || ch === "\r")) break;
    else if (!inQuotes && ch in counts) counts[ch]!++;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]!;
  return best[1] > 0 ? best[0] : ",";
}

/** Parses CSV text into rows of cells. Fully empty lines are skipped. */
export function parseCsv(text: string, delimiter = sniffDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let i = 0;
  const pushRow = () => {
    row.push(cell);
    cell = "";
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell.trim() === "") {
      cell = "";
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      pushRow();
    } else if (ch === "\n") {
      pushRow();
    } else {
      cell += ch;
    }
    i++;
  }
  if (cell !== "" || row.length) pushRow();
  return rows;
}

/** Header row + records keyed by column index. */
export interface CsvTable {
  headers: string[];
  rows: string[][];
}

export function readTable(bytes: Buffer | Uint8Array): CsvTable {
  const all = parseCsv(decodeCsv(bytes));
  const [headers = [], ...rows] = all;
  return { headers: headers.map((h) => h.trim()), rows };
}

const needsQuotes = /[",\r\n]|^\s|\s$/;
/** Formula injection guard: spreadsheet apps run cells starting with = + - @ as formulas. */
const formulaStart = /^[=+\-@\t\r]/;

function cellOut(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "string" ? v : String(v);
  // Numbers like "-5" are kept; text that looks like a formula is neutralised.
  if (formulaStart.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return needsQuotes.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** Rows → CSV text with a UTF-8 BOM (so Excel shows Urdu, Arabic and accents correctly). */
export function toCsv(headers: string[], rows: unknown[][]): string {
  return `${String.fromCharCode(0xfeff)}${csvLines([headers])}${csvLines(rows)}`;
}

/** Rows as CSV lines, each ending in CRLF (no BOM or header): for files built in parts. */
export function csvLines(rows: unknown[][]): string {
  let out = "";
  for (const r of rows) out += `${r.map(cellOut).join(",")}\r\n`;
  return out;
}
