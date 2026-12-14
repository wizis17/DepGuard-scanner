import type { AdvisoryStore, CachedAdvisory } from "../modules/osv/advisory-store.js";
import type { OsvRecord } from "../modules/osv/osv-client.js";

/** In-memory AdvisoryStore for unit tests; dates are cut to milliseconds, as PostgreSQL does. */
export function createMemoryAdvisoryStore(initial: OsvRecord[] = []): AdvisoryStore {
  const kept = new Map<string, CachedAdvisory>();
  const save = (record: OsvRecord) => {
    kept.set(record.id, { osvId: record.id, modifiedAt: new Date(record.modified), record: structuredClone(record) });
  };
  initial.forEach(save);

  return {
    async findMany(osvIds) {
      return osvIds.flatMap((id) => {
        const advisory = kept.get(id);
        return advisory ? [structuredClone(advisory)] : [];
      });
    },
    async save(record) {
      save(record);
    },
  };
}
