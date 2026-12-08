/** Resources that appear in URLs and belong to one user (guide §15). */
export type OwnedResource = "project" | "scan" | "finding";

export interface OwnershipStore {
  /**
   * true only when the resource exists and belongs to the user. An id that does not exist and
   * an id owned by someone else both give false, so callers can't tell them apart.
   */
  isOwner(resource: OwnedResource, id: string, userId: string): Promise<boolean>;
}
