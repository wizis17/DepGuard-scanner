import { readFileSync } from "node:fs";
import PDFDocument from "pdfkit";
import type { ReportContent, ReportRow } from "./report-content.js";

// Geist (OFL-1.1, assets/fonts/LICENSE.txt), the app's own font, without its ligature table (assets/fonts/README.md).
// The path works from src/ and dist/.
const REGULAR = readFileSync(new URL("../../../assets/fonts/Geist-Regular.ttf", import.meta.url));
const BOLD = readFileSync(new URL("../../../assets/fonts/Geist-Bold.ttf", import.meta.url));

const MARGIN = 48;
const FOOTER_SPACE = 40;
const INK = "#1c1b19";
const MUTED = "#6b6862";
const RULE = "#d9d6cf";

/** Table columns: label, width in points (A4 is 595 wide, so 499 between the margins), and the row field. */
const COLUMNS: { label: string; width: number; field: keyof Omit<ReportRow, "fix"> }[] = [
  { label: "Severity", width: 56, field: "severity" },
  { label: "Package", width: 112, field: "pkg" },
  { label: "Type", width: 70, field: "kind" },
  { label: "Advisory", width: 130, field: "advisory" },
  { label: "Affected range", width: 76, field: "range" },
  { label: "Fixed in", width: 55, field: "fixed" },
];
const CELL_GAP = 6;

/**
 * Tracker 13.2: draws the report's content on A4 pages. The table's header repeats on each page,
 * and every page gets the footer note and "Page N of M". A letter the font lacks (CJK, emoji) is
 * drawn as an empty box by fontkit; it never fails.
 */
export function renderPdf(content: ReportContent, { compress = true }: { compress?: boolean } = {}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: MARGIN, bufferPages: true, compress, info: { Title: content.title, Author: "DepGuard" } });
  doc.registerFont("regular", REGULAR);
  doc.registerFont("bold", BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom - FOOTER_SPACE;
  const ensureRoom = (height: number, onNewPage?: () => void) => {
    if (doc.y + height <= bottom()) return;
    doc.addPage();
    onNewPage?.();
  };

  // Title and what was scanned.
  doc.font("bold").fontSize(18).fillColor(INK).text(content.title, left, MARGIN, { width });
  doc.moveDown(0.3).font("regular").fontSize(9.5).fillColor(MUTED);
  for (const line of [content.scanLine, content.repoLine, content.packagesLine, content.source]) if (line) doc.text(line, { width });

  // Totals per severity.
  doc.moveDown(0.8).font("bold").fontSize(11).fillColor(INK);
  doc.text(content.totals.map((t) => `${t.count} ${t.label}`).join("    "), left, doc.y, { width });
  doc.moveDown(1);

  const tableHeader = () => {
    let x = left;
    doc.font("bold").fontSize(8.5).fillColor(MUTED);
    const y = doc.y;
    for (const c of COLUMNS) {
      doc.text(c.label, x, y, { width: c.width - CELL_GAP });
      x += c.width;
    }
    doc.y = y + 14;
    doc.moveTo(left, doc.y - 3).lineTo(left + width, doc.y - 3).strokeColor(RULE).lineWidth(0.6).stroke();
  };

  if (content.empty !== null) {
    doc.font("regular").fontSize(10.5).fillColor(INK).text(content.empty, left, doc.y, { width });
  } else {
    tableHeader();
    for (const row of content.rows) {
      doc.font("regular").fontSize(8.5);
      const cellsHeight = Math.max(...COLUMNS.map((c) => doc.heightOfString(row[c.field], { width: c.width - CELL_GAP })));
      const fixHeight = row.fix ? doc.heightOfString(`Suggested fix: ${row.fix}`, { width: width - COLUMNS[0]!.width }) + 3 : 0;
      ensureRoom(cellsHeight + fixHeight + 10, tableHeader);
      const y = doc.y + 3;
      let x = left;
      for (const c of COLUMNS) {
        doc.font(c.field === "severity" ? "bold" : "regular").fillColor(INK).text(row[c.field], x, y, { width: c.width - CELL_GAP });
        x += c.width;
      }
      doc.y = y + cellsHeight;
      if (row.fix) {
        doc.font("regular").fillColor(MUTED).text(`Suggested fix: ${row.fix}`, left + COLUMNS[0]!.width, doc.y + 3, { width: width - COLUMNS[0]!.width });
      }
      doc.y += 5;
      doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor(RULE).lineWidth(0.4).stroke();
    }
  }

  if (content.unchecked.length > 0) {
    doc.moveDown(1.2);
    ensureRoom(40);
    doc.font("bold").fontSize(11).fillColor(INK).text("Not checked", left, doc.y, { width });
    doc.font("regular").fontSize(9).fillColor(MUTED);
    for (const line of content.unchecked) {
      ensureRoom(doc.heightOfString(line, { width }));
      doc.text(line, left, doc.y, { width });
    }
  }

  // Footer on every page, once the page count is known. Drawn below the bottom margin, so the
  // margin is set aside while drawing; otherwise pdfkit would start a new page.
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGIN - 22;
    doc.font("regular").fontSize(7.5).fillColor(MUTED);
    doc.text(content.footer, left, y, { width: width - 70 });
    doc.text(`Page ${i - start + 1} of ${count}`, left + width - 60, y, { width: 60, align: "right" });
    doc.page.margins.bottom = keep;
  }

  doc.end();
  return done;
}
