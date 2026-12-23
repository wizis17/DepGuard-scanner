import { describe, expect, it } from "vitest";
import { reportFinding, reportOf } from "../../test/report-fixture.js";
import { buildCsv } from "./report-csv.js";

const BOM = "﻿";
const HEADER = "severity,package,version,direct,dev,advisory,aliases,summary,affected_range,fixed_version,path,suggested_fix,advisory_url";
/** The rows of a CSV, without the BOM and the final line end. */
const rows = (csv: string) => csv.slice(BOM.length).split("\r\n").slice(0, -1);

describe("CSV report (tracker 13.2, wireframe 9)", () => {
  it("starts with a BOM and the header, one CRLF-ended row per finding", () => {
    const csv = buildCsv(reportOf([reportFinding()]));

    expect(csv.startsWith(BOM + HEADER + "\r\n")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(rows(csv)).toEqual([
      HEADER,
      'HIGH,qs,6.7.0,false,false,GHSA-hrpp-h998-j3pp,CVE-2022-24999,Prototype pollution in qs,>=6.7.0 <6.7.3,6.7.3,express > body-parser > qs,' +
        '"""overrides"": { ""express"": { ""qs"": ""6.7.3"" } } in the root package.json, then npm install",https://osv.dev/vulnerability/GHSA-hrpp-h998-j3pp',
    ]);
  });

  it("leaves a missing value empty, never null or N/A", () => {
    const csv = buildCsv(
      reportOf([reportFinding({ severity: "UNKNOWN", summary: null, affectedRange: null, fixedVersion: null, via: null, aliases: [], remediation: { kind: "none" } })]),
    );

    expect(rows(csv)[1]).toBe("UNKNOWN,qs,6.7.0,false,false,GHSA-hrpp-h998-j3pp,,,,,,,https://osv.dev/vulnerability/GHSA-hrpp-h998-j3pp");
  });

  it("joins aliases with a semicolon and says direct and dev as true or false", () => {
    const csv = buildCsv(reportOf([reportFinding({ isDirect: true, isDev: true, aliases: ["CVE-1", "CVE-2"] })]));

    expect(rows(csv)[1]).toMatch(/^HIGH,qs,6\.7\.0,true,true,GHSA-hrpp-h998-j3pp,CVE-1; CVE-2,/);
  });

  it("quotes a cell with quotes, commas or line breaks, doubling the quotes", () => {
    const csv = buildCsv(reportOf([reportFinding({ summary: 'He said "hi", then\nleft' })]));

    expect(csv).toContain(',"He said ""hi"", then\nleft",');
  });

  describe("never lets a cell run as a spreadsheet formula (OWASP CSV injection)", () => {
    it("puts a quote mark before a name starting with =", () => {
      const csv = buildCsv(reportOf([reportFinding({ packageName: '=HYPERLINK("http://x","y")' })]));

      expect(rows(csv)[1]).toContain(',"\'=HYPERLINK(""http://x"",""y"")",');
    });

    it.each(["+1", "-2+3", "@SUM(A1)", "\tx", "\rx"])("puts a quote mark before the summary %j", (summary) => {
      const csv = buildCsv(reportOf([reportFinding({ summary })]));

      expect(csv).toContain(`'${summary}`);
      expect(csv).not.toContain(`,${summary}`);
    });
  });

  it("is only the header when the scan found nothing", () => {
    expect(buildCsv(reportOf([]))).toBe(BOM + HEADER + "\r\n");
  });
});
