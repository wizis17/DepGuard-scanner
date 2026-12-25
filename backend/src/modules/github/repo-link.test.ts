import { describe, expect, it } from "vitest";
import { isBranchName, isCommitSha, isLockfilePath, parseRepoLink } from "./repo-link.js";

describe("parseRepoLink (tracker 13.4, D49)", () => {
  it.each([
    "https://github.com/octo-org/my.repo_1",
    "http://github.com/octo-org/my.repo_1/",
    "github.com/octo-org/my.repo_1.git",
    "www.github.com/octo-org/my.repo_1",
    "https://www.github.com/octo-org/my.repo_1",
    "octo-org/my.repo_1",
    "  https://github.com/octo-org/my.repo_1/tree/main/packages  ",
    "https://github.com/octo-org/my.repo_1/blob/main/package-lock.json",
    "https://GitHub.com/octo-org/my.repo_1",
  ])("reads %j as octo-org/my.repo_1", (link) => {
    expect(parseRepoLink(link)).toEqual({ owner: "octo-org", name: "my.repo_1" });
  });

  it.each([
    "",
    "   ",
    "https://github.com.evil.com/a/b",
    "https://evil.com/github.com/a/b",
    "https://github.com/a",
    "https://github.com/a/b/../c",
    "https://github.com/a/b/tree/../c",
    "ftp://github.com/a/b",
    "https://github.com/owner/repo?tab=x",
    "https://github.com/owner/repo#readme",
    "https://user@github.com/owner/repo",
    "https://github.com:8443/owner/repo",
    "https://github.com/owner/repo/issues",
    "owner/..",
    "owner/.",
    "-owner/repo",
    "owner-/repo",
    "a--b/repo",
    `${"a".repeat(40)}/repo`,
    `owner/${"r".repeat(101)}`,
    "owner/re po",
    "owner/repo/extra",
    "javascript:alert(1)",
  ])("refuses %j", (link) => {
    expect(parseRepoLink(link)).toBeNull();
  });

  it("keeps a 39-character owner", () => {
    expect(parseRepoLink(`${"a".repeat(39)}/repo`)).toEqual({ owner: "a".repeat(39), name: "repo" });
  });
});

describe("isBranchName", () => {
  it.each(["main", "feature/x-1", "release-2.0", "v1"])("accepts %j", (name) => {
    expect(isBranchName(name)).toBe(true);
  });

  it.each(["", "a..b", "a b", "/a", "a/", "a~1", "a:b", "a^b", "a?b", "a*b", "a[b", "a\\b", "a@{1}", ".a", "a.", "a\tb", "x".repeat(256)])(
    "refuses %j",
    (name) => {
      expect(isBranchName(name)).toBe(false);
    },
  );
});

describe("isLockfilePath", () => {
  it.each(["package-lock.json", "packages/web/package-lock.json"])("accepts %j", (path) => {
    expect(isLockfilePath(path)).toBe(true);
  });

  it.each([
    "../package-lock.json",
    "a/../package-lock.json",
    "/package-lock.json",
    "node_modules/x/package-lock.json",
    "package.json",
    "my-package-lock.json",
    "a//package-lock.json",
    "./package-lock.json",
    "",
  ])("refuses %j", (path) => {
    expect(isLockfilePath(path)).toBe(false);
  });
});

describe("isCommitSha", () => {
  it("accepts 40 lower-case hex characters", () => {
    expect(isCommitSha("0123456789abcdef0123456789abcdef01234567")).toBe(true);
  });

  it.each(["0123456789abcdef0123456789abcdef0123456", "0123456789ABCDEF0123456789ABCDEF01234567", "g".repeat(40), ""])("refuses %j", (sha) => {
    expect(isCommitSha(sha)).toBe(false);
  });
});
