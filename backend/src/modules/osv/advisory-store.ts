import type { OsvRecord } from "./osv-client.js";

/** A kept copy of an OSV advisory (guide §10, Vulnerability). */
export interface CachedAdvisory {
  osvId: string;
  /** OSV's `modified` date of the kept copy, to the millisecond. */
  modifiedAt: Date;
  /** The record exactly as OSV sent it. */
  record: OsvRecord;
}

/** Advisories are public data shared by every scan and user (D2), so nothing here is per user. */
export interface AdvisoryStore {
  /** The kept copies among these ids; ids not kept yet are left out. */
  findMany(osvIds: string[]): Promise<CachedAdvisory[]>;
  /** Keeps the record, replacing any older copy with the same id. */
  save(record: OsvRecord): Promise<void>;
}
