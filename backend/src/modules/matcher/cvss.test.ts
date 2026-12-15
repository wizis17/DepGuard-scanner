import { describe, expect, it } from "vitest";
import { cvss3BaseScore } from "./cvss.js";

describe("CVSS 3.x base score from a vector", () => {
  it.each([
    // Published scores (NVD / FIRST examples), so the formula is checked against independent numbers.
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", 9.8], // e.g. Shellshock, CVE-2014-6271
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N", 7.5], // Heartbleed, CVE-2014-0160
    ["CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H", 7.2], // lodash, CVE-2021-23337 (fixture GHSA-35jh-r3h4-6jhm)
    ["CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:H", 9.9], // scope changed, low privileges
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H", 10.0], // capped at 10
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1], // typical reflected XSS
    ["CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N", 5.4], // typical stored XSS
    ["CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H", 7.8], // local privilege escalation
    ["CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N", 5.9],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N", 0.0], // no impact
  ])("%s → %d", (vector, score) => {
    expect(cvss3BaseScore(vector)).toBe(score);
  });

  it("reads CVSS 3.0 vectors with the same formula", () => {
    expect(cvss3BaseScore("CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toBe(9.8);
  });

  it("accepts the metrics in any order and ignores temporal and environmental ones", () => {
    expect(cvss3BaseScore("CVSS:3.1/A:H/I:H/C:H/S:U/UI:N/PR:N/AC:L/AV:N")).toBe(9.8);
    expect(cvss3BaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/E:P/RL:O/RC:C/CR:H/MAV:L")).toBe(9.8);
  });

  it.each([
    ["CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N", "CVSS 4.0 has a different formula"],
    ["AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", "no version prefix"],
    ["CVSS:2.0/AV:N/AC:L/Au:N/C:P/I:P/A:P", "CVSS 2"],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H", "a base metric missing"],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/A:L", "a metric given twice"],
    ["CVSS:3.1/AV:X/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", "a value the metric doesn't have"],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/ZZ:Q", "an unknown metric"],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/", "an empty part"],
    ["CVSS:3.1/AV:constructor/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", "a value named like a built-in property"],
    ["CVSS:3.1/AV:N/AC:L/PR:toString/UI:N/S:C/C:H/I:H/A:H", "a built-in name as the privilege value, scope changed"],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/constructor:X", "a metric named like a built-in property"],
    ["", "nothing"],
  ])("gives no score for %s (%s)", (vector) => {
    expect(cvss3BaseScore(vector)).toBeNull();
  });
});
