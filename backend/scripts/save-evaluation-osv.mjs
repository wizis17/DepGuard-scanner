// Saves OSV's answers for the controlled test set (tracker 14.1), so its tests need no network.
// Run from backend/ with `npm run eval:save-osv`. The expected answers are NOT made here: they
// come from GitHub's advisories, so a change in OSV's data shows up as a failing test.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const SET = new URL("../../test-fixtures/evaluation/", import.meta.url);
const OSV = "https://api.osv.dev/v1";

async function ask(path, init) {
  const response = await fetch(`${OSV}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`OSV answered HTTP ${response.status} for ${path}`);
  return response.text();
}

const packages = new Map();
const advisories = new Set();
for (const entry of readdirSync(SET, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === "osv") continue;
  const read = (file) => JSON.parse(readFileSync(new URL(`${entry.name}/${file}`, SET), "utf8"));
  const expected = read("expected.json");
  if (expected.rejected) continue; // never reaches OSV
  for (const [path, { name, version }] of Object.entries(read("package-lock.json").packages)) {
    if (path === "") continue;
    const packageName = name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    packages.set(`${packageName}@${version}`, { package: { name: packageName, ecosystem: "npm" }, version });
  }
  // OSV doesn't list these for the installed version; the tests ask the matcher about them.
  for (const { advisory } of expected.notAffected) advisories.add(advisory);
}

const keys = [...packages.keys()].sort();
const { results } = JSON.parse(await ask("/querybatch", { method: "POST", body: JSON.stringify({ queries: keys.map((key) => packages.get(key)) }) }));
if (results.length !== keys.length || results.some((r) => r.next_page_token)) throw new Error("OSV's answer is incomplete");

const answers = {};
keys.forEach((key, i) => {
  answers[key] = (results[i].vulns ?? []).map(({ id, modified }) => ({ id, modified }));
  for (const { id } of answers[key]) advisories.add(id);
  console.log(key.padEnd(24), answers[key].map((v) => v.id).join(" ") || "-");
});

// Everything is fetched before anything is replaced, so a failed run leaves the old copy whole.
const records = await Promise.all([...advisories].map(async (id) => [id, await ask(`/vulns/${encodeURIComponent(id)}`)]));
const folder = new URL("osv/", SET);
rmSync(new URL("records/", folder), { recursive: true, force: true });
mkdirSync(new URL("records/", folder), { recursive: true });
for (const [id, text] of records) writeFileSync(new URL(`records/${id}.json`, folder), text);
writeFileSync(new URL("answers.json", folder), `${JSON.stringify({ savedOn: new Date().toISOString().slice(0, 10), answers }, null, 2)}\n`);
console.log(`Saved ${keys.length} packages and ${records.length} advisory records.`);
