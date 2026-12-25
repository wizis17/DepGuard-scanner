import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reportFinding, reportOf } from "../../test/report-fixture.js";
import { reportContent } from "./report-content.js";
import { renderPdf } from "./report-pdf.js";

/** Pages in an uncompressed PDF: one "/Type /Page" object each ("/Pages" is the page tree). */
const pageCount = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g)?.length ?? 0;

/** The table tags in a TrueType file's directory (numTables at byte 4, 16-byte entries from byte 12). */
const tablesOf = (file: Buffer) => Array.from({ length: file.readUInt16BE(4) }, (_, i) => file.toString("latin1", 12 + i * 16, 16 + i * 16));

describe("PDF report font (tracker 13.2, D47)", () => {
  // Ligatures ("fi" as one glyph) copy out of a PDF wrongly, and switching them off per call makes
  // pdfkit skip its layout cache (about 11 times slower). So the shipped copies have no GSUB table.
  it.each(["Geist-Regular.ttf", "Geist-Bold.ttf"])("ships %s without the ligature table", (name) => {
    const file = readFileSync(new URL(`../../../assets/fonts/${name}`, import.meta.url));

    expect(tablesOf(file)).toContain("glyf");
    expect(tablesOf(file)).not.toContain("GSUB");
  });

  it("draws 500 findings quickly, so a report never holds up the server for long", async () => {
    const findings = Array.from({ length: 500 }, (_, i) => reportFinding({ id: `f${i}`, packageName: `package-${i}` }));
    const content = reportContent(reportOf(findings));

    // This thread's own processor time, so other tests running at the same moment hardly count.
    const started = process.threadCpuUsage();
    await renderPdf(content);
    const { user, system } = process.threadCpuUsage(started);

    // About 0.2 s here; with the layout cache skipped it was about 2.5 s.
    expect((user + system) / 1000).toBeLessThan(1500);
  });
});

describe("PDF report (tracker 13.2)", () => {
  it("is a PDF file", async () => {
    const pdf = await renderPdf(reportContent(reportOf([reportFinding()])));

    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.toString("latin1")).toContain("%%EOF");
  });

  it("goes on to more pages for a long report", async () => {
    const findings = Array.from({ length: 120 }, (_, i) => reportFinding({ id: `f${i}`, packageName: `package-${i}` }));

    const pdf = await renderPdf(reportContent(reportOf(findings)), { compress: false });

    expect(pageCount(pdf)).toBeGreaterThan(1);
  });

  it("draws text the font has no letters for (CJK, emoji) without failing", async () => {
    // Drawn fields: the title (project name), the package and the advisory's aliases.
    const content = reportContent(reportOf([reportFinding({ packageName: "原型污染😀", aliases: ["пакет"] })], { projectName: "Café ☕ 原型" }));

    await expect(renderPdf(content)).resolves.toBeInstanceOf(Buffer);
  });

  it("draws the source line of a GitHub import", async () => {
    const content = reportContent(reportOf([reportFinding()], { source: { repo: "octo/shop", ref: "main", commit: "a".repeat(40) } }));

    const pdf = await renderPdf(content, { compress: false });

    expect(content.repoLine).not.toBeNull();
    expect(pageCount(pdf)).toBe(1);
  });

  it("draws a report with no findings", async () => {
    const pdf = await renderPdf(reportContent(reportOf([])), { compress: false });

    expect(pageCount(pdf)).toBe(1);
  });
});
