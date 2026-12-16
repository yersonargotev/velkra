/**
 * Receipts as a PDF to share: paper 58 mm wide and as long as the receipt,
 * set in the PDF's built-in Courier, so it needs no library, no font
 * download, and no connection.
 */

/** One row of a receipt, as both its printed and its PDF forms lay it out. */
export type ReceiptRow =
  | { kind: "center"; text: string; bold?: boolean }
  | { kind: "text"; text: string }
  | { kind: "pair"; left: string; right: string; bold?: boolean }
  | { kind: "rule" };

/** PDF points per millimetre. */
const MM = 72 / 25.4;
const PAGE_WIDTH = 58 * MM;
const MARGIN = 4 * MM;
const FONT_SIZE = 8;
const LEADING = 10;
/** Courier's characters are 0.6 of its size wide. */
const COLUMNS = Math.floor((PAGE_WIDTH - 2 * MARGIN) / (FONT_SIZE * 0.6));

type Line = { text: string; bold: boolean };

/**
 * The text in characters Courier's WinAnsi encoding has: typographic
 * punctuation as its plain form, and anything else it lacks as "?".
 */
function winAnsi(text: string) {
  return text
    .normalize("NFC")
    .replaceAll(/[\u{A0}\u{2007}\u{2009}\u{202F}]/gu, " ")
    .replaceAll(/[\u{2018}\u{2019}]/gu, "'")
    .replaceAll(/[\u{201C}\u{201D}]/gu, '"')
    .replaceAll(/[\u{2013}\u{2014}]/gu, "-")
    .replaceAll("\u{2026}", "...")
    .replaceAll(/[^\x20-\x7E\u{A0}-\u{FF}]/gu, "?");
}

/** Words in lines of at most `width` characters, cutting longer words. */
function wrap(text: string, width = COLUMNS) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    let rest = word;
    while (rest.length > width) {
      if (line) lines.push(line);
      line = "";
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    if (!rest) continue;
    if (!line) line = rest;
    else if (line.length + 1 + rest.length <= width) line += ` ${rest}`;
    else {
      lines.push(line);
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function layout(rows: readonly ReceiptRow[]): Line[] {
  return rows.flatMap((row): Line[] => {
    if (row.kind === "rule")
      return [{ text: "-".repeat(COLUMNS), bold: false }];
    if (row.kind === "text")
      return wrap(winAnsi(row.text)).map((text) => ({ text, bold: false }));
    const bold = row.bold ?? false;
    if (row.kind === "center")
      return wrap(winAnsi(row.text)).map((text) => ({
        text: " ".repeat(Math.floor((COLUMNS - text.length) / 2)) + text,
        bold,
      }));
    const right = winAnsi(row.right).slice(0, COLUMNS);
    const left = wrap(winAnsi(row.left));
    const last = left.pop() ?? "";
    const lines = left.map((text) => ({ text, bold }));
    if (last.length + 1 + right.length <= COLUMNS)
      return [
        ...lines,
        { text: last.padEnd(COLUMNS - right.length) + right, bold },
      ];
    return [
      ...lines,
      { text: last, bold },
      { text: right.padStart(COLUMNS), bold },
    ];
  });
}

/** A PDF literal string: its delimiters and backslash escaped. */
function literal(text: string) {
  return `(${text.replaceAll(/[\\()]/g, (char) => `\\${char}`)})`;
}

/** A one-page PDF of the receipt, named `name`. */
export function receiptPdf(name: string, rows: readonly ReceiptRow[]): File {
  const lines = layout(rows);
  const height = 2 * MARGIN + lines.length * LEADING;
  const content = lines
    .map(
      ({ text, bold }, i) =>
        `BT /${bold ? "F2" : "F1"} ${FONT_SIZE} Tf ${MARGIN.toFixed(2)} ${(height - MARGIN - FONT_SIZE - i * LEADING).toFixed(2)} Td ${literal(text)} Tj ET`,
    )
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${height.toFixed(2)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Title ${literal(winAnsi(name))} /Producer (Velkra) >>`,
  ];
  // Every character is one byte, so string offsets are byte offsets.
  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  for (const [i, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = Uint8Array.from(pdf, (char) => char.charCodeAt(0));
  return new File([bytes], `${name}.pdf`, { type: "application/pdf" });
}

/**
 * Shares the file through the phone's share sheet, such as to WhatsApp, or
 * downloads it where the browser cannot share files. Call it straight from
 * the tap: the share sheet opens only on a User's gesture.
 */
export async function shareFile(
  file: File,
): Promise<"shared" | "downloaded" | "cancelled"> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError")
        return "cancelled";
      // Sharing failed: downloading still gives the User the file.
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "downloaded";
}
