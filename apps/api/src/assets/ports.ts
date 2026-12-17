/**
 * Seams to the master-data slice (tag allocation, custom field validation). The asset module depends on these
 * two interfaces only; `AssetsModule` binds the Prisma-backed defaults of default-ports.ts, and the
 * master-data module's versions replace them by overriding the injection tokens.
 */
export const TAG_ALLOCATOR = 'ASSETS_TAG_ALLOCATOR';
export const CUSTOM_FIELDS_VALIDATOR = 'ASSETS_CUSTOM_FIELDS_VALIDATOR';

export interface TagAllocator {
  /**
   * Issues `count` consecutive tags `OFT-<PREFIX>-<5 digits>` for a category prefix from the TagSequence row, in
   * the caller's transaction (SRS 4.6.7). A rolled back create rolls the counter back too, so tags have no gaps.
   */
  allocate(prefix: string, count?: number): Promise<string[]>;
}

export interface CustomFieldsValidator {
  /**
   * Validates `values` against the active ASSET definitions of the category chain (BR-127) and returns the
   * cleaned object. Throws ApiError VALIDATION_FAILED with `details.fields` on any error. With `partial` only the
   * keys given are checked (required fields are not enforced), used when an update sends a subset.
   */
  validate(categoryId: string, values: Record<string, unknown> | undefined, opts?: { partial?: boolean }): Promise<Record<string, unknown>>;
}
