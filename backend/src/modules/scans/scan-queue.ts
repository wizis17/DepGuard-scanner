import type { ScanRunStore } from "./scan-run-store.js";
import type { ScanRunner } from "./scan-runner.js";

/**
 * D36. The `startScan` an upload calls: the run goes on in the background and the upload's 202
 * doesn't wait for it. A run that throws (e.g. the database went away) is logged, never left as
 * an unhandled rejection; the scan then stays PENDING and is picked up at the next server start.
 */
export function runInBackground(runner: ScanRunner, logError: (error: unknown) => void) {
  return (scanId: string): void => {
    runner.run(scanId).catch(logError);
  };
}

export interface ResumeOptions {
  store: Pick<ScanRunStore, "requeueInterrupted">;
  runner: ScanRunner;
  logError: (error: unknown) => void;
}

/**
 * D36. At server start: scans a stopped server left RUNNING go back to the queue, then every
 * waiting scan runs, oldest first, one at a time, so OSV isn't asked about many scans at once.
 * Never throws: a failed run or an unreadable queue is logged and the server keeps starting.
 */
export async function resumeQueuedScans({ store, runner, logError }: ResumeOptions): Promise<void> {
  let queue: string[];
  try {
    queue = await store.requeueInterrupted();
  } catch (error) {
    logError(error);
    return;
  }
  for (const scanId of queue) {
    try {
      await runner.run(scanId);
    } catch (error) {
      logError(error);
    }
  }
}
