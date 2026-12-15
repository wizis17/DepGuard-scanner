import { describe, expect, it } from "vitest";
import { resumeQueuedScans, runInBackground } from "./scan-queue.js";
import type { FinalStatus, ScanRunner } from "./scan-runner.js";

/** A runner whose runs finish only when the test says so, recording what ran and how many at once. */
function controlledRunner() {
  const ran: string[] = [];
  const finishers: (() => void)[] = [];
  let running = 0;
  let mostAtOnce = 0;
  const runner: ScanRunner = {
    run(scanId) {
      ran.push(scanId);
      running++;
      mostAtOnce = Math.max(mostAtOnce, running);
      return new Promise<FinalStatus | null>((resolve) =>
        finishers.push(() => {
          running--;
          resolve("COMPLETED");
        }),
      );
    },
  };
  const finishNext = async () => {
    finishers.shift()!();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { runner, ran, finishNext, mostAtOnce: () => mostAtOnce };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe("starting a scan after an upload", () => {
  it("returns at once and lets the run go on in the background", async () => {
    const { runner, ran, finishNext } = controlledRunner();
    const start = runInBackground(runner, () => {});

    const returned = start("scan-1");

    expect(returned).toBeUndefined();
    expect(ran).toEqual(["scan-1"]);
    await finishNext();
  });

  it("logs a run that throws instead of leaving an unhandled rejection", async () => {
    const broken = new Error("database gone");
    const logged: unknown[] = [];
    const start = runInBackground({ run: () => Promise.reject(broken) }, (e) => logged.push(e));

    start("scan-1");
    await tick();

    expect(logged).toEqual([broken]);
  });
});

describe("resuming queued scans when the server starts (D36)", () => {
  it("runs every waiting scan, oldest first, one at a time", async () => {
    const { runner, ran, finishNext, mostAtOnce } = controlledRunner();
    const store = { requeueInterrupted: async () => ["old", "new"] };

    const done = resumeQueuedScans({ store, runner, logError: () => {} });
    await tick();
    expect(ran).toEqual(["old"]); // "new" waits: OSV isn't asked about many scans at once
    await finishNext();
    expect(ran).toEqual(["old", "new"]);
    await finishNext();
    await done;

    expect(mostAtOnce()).toBe(1);
  });

  it("goes on with the next scan when one run throws, and logs it", async () => {
    const broken = new Error("database gone");
    const ran: string[] = [];
    const logged: unknown[] = [];
    const runner: ScanRunner = {
      async run(scanId) {
        ran.push(scanId);
        if (scanId === "a") throw broken;
        return "COMPLETED";
      },
    };

    await resumeQueuedScans({ store: { requeueInterrupted: async () => ["a", "b"] }, runner, logError: (e) => logged.push(e) });

    expect(ran).toEqual(["a", "b"]);
    expect(logged).toEqual([broken]);
  });

  it("logs and gives up quietly when the queue can't be read (database down at start)", async () => {
    const broken = new Error("connect ECONNREFUSED");
    const logged: unknown[] = [];

    await expect(
      resumeQueuedScans({
        store: { requeueInterrupted: () => Promise.reject(broken) },
        runner: { run: async () => null },
        logError: (e) => logged.push(e),
      }),
    ).resolves.toBeUndefined();

    expect(logged).toEqual([broken]);
  });
});
