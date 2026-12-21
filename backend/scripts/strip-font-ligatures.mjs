// Tracker 13.2 (D47): removes the GSUB table (ligatures and other substitutions) from TrueType
// fonts, for the PDF report. A ligature such as "fi" is one glyph that copies out of a PDF wrongly
// ("Suggested fx"), and switching ligatures off per text call makes pdfkit skip its layout cache
// (about 11 times slower). Only the table directory changes: the GSUB entry is dropped and the
// other entries keep their offsets, so every other table is byte-for-byte the same.
//
// Usage: node scripts/strip-font-ligatures.mjs assets/fonts/Geist-Regular.ttf assets/fonts/Geist-Bold.ttf
import { readFileSync, writeFileSync } from "node:fs";

for (const path of process.argv.slice(2)) {
  const font = readFileSync(path);
  const count = font.readUInt16BE(4);
  const entries = Array.from({ length: count }, (_, i) => font.subarray(12 + i * 16, 28 + i * 16));
  const keep = entries.filter((entry) => entry.toString("latin1", 0, 4) !== "GSUB");
  if (keep.length === count) {
    console.log(`${path}: no GSUB table, unchanged`);
    continue;
  }
  const out = Buffer.from(font);
  const n = keep.length;
  const power = 2 ** Math.floor(Math.log2(n));
  out.writeUInt16BE(n, 4); // numTables
  out.writeUInt16BE(power * 16, 6); // searchRange
  out.writeUInt16BE(Math.log2(power), 8); // entrySelector
  out.writeUInt16BE(n * 16 - power * 16, 10); // rangeShift
  keep.forEach((entry, i) => entry.copy(out, 12 + i * 16));
  out.fill(0, 12 + n * 16, 12 + count * 16); // the freed directory slot
  writeFileSync(path, out);
  console.log(`${path}: GSUB removed (${count} -> ${n} tables)`);
}
