import type { OwnedResource, OwnershipStore } from "../modules/ownership/ownership-store.js";

/** Ownership kept in a Map, for HTTP tests that need no database. */
export function createMemoryOwnershipStore() {
  const owners = new Map<string, string>(); // "project:<id>" → userId

  const store: OwnershipStore = {
    async isOwner(resource, id, userId) {
      return owners.get(`${resource}:${id}`) === userId;
    },
  };

  return {
    store,
    add(resource: OwnedResource, id: string, ownerId: string) {
      owners.set(`${resource}:${id}`, ownerId);
    },
  };
}
