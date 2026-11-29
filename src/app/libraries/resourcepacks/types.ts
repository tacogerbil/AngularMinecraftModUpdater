/** Where a dropped resource pack's metadata came from. */
export type PackSource = 'modrinth' | 'curseforge' | 'local';

/** Format range accepted by `supported_formats` and overlay `formats`. */
export type FormatRange =
  number | [number, number] | { min_inclusive: number; max_inclusive: number };

/** Single overlay entry from `pack.mcmeta`. */
export interface PackOverlayEntry {
  directory: string;
  formats: FormatRange;
}

/** Parsed fields from a resource pack's `pack.mcmeta`. */
export interface PackMcmeta {
  packFormat: number | null;
  supportedFormats: { min: number; max: number } | null;
  description: string | null;
  overlays: PackOverlayEntry[];
}

/** Lookup metadata attached to a resource pack (Modrinth, CurseForge, or local). */
export interface PackMetadata {
  source: PackSource;
  /** Namespaced project ID (e.g. `mr:<id>` or `cf:<id>`), null for local packs. */
  projectId: string | null;
  name: string;
  slug: string | null;
  descriptionText: string;
  /** Namespaced required dependency project IDs (`mr:<id>` or `cf:<id>`). */
  requiredProjectIds: string[];
  iconUrl: string | null;
}

/** Pure input describing one dropped resource pack for ordering. */
export interface ResourcePackInput {
  /** SHA-1 hex digest of the zip (unique pack ID). */
  id: string;
  fileName: string;
  displayName: string;
  /** Monotonic index recording drop order (0 = dropped first). */
  dropIndex: number;
  /** All file paths inside the zip (forward-slash normalized, no leading slash). */
  files: string[];
  mcmeta: PackMcmeta | null;
  meta: PackMetadata;
}

/** Strength tier of an ordering constraint ("A above B"). */
export type EdgeStrength =
  'strong-dep' | 'strong-text' | 'medium-name' | 'weak-overlap';

/** Directed ordering edge: `aboveId` should load above `belowId`. */
export interface OrderEdge {
  aboveId: string;
  belowId: string;
  strength: EdgeStrength;
  reason: string;
}

/** File-level clash between two packs. */
export interface PackClash {
  otherId: string;
  otherName: string;
  paths: string[];
  /** True when the app could not decide which pack should go above. */
  undecided: boolean;
}

/** Computed position metadata for one pack in the ordered list. */
export interface OrderedPack {
  id: string;
  reason: string;
  manual: boolean;
  checkThis: boolean;
  orderMatters: boolean;
  clashes: PackClash[];
}

/** Output of `computePackOrder`: packs ordered top (highest priority) to bottom. */
export interface OrderResult {
  ordered: OrderedPack[];
  edges: OrderEdge[];
}

/** Pure input describing one resource pack's raw files for merging. */
export interface MergePackData {
  id: string;
  name: string;
  mcmeta: PackMcmeta | null;
  /** Map of normalized zip path -> raw file bytes. */
  files: Map<string, Uint8Array>;
  packPng: Uint8Array | null;
}

/** Output of `mergeResourcePacks`. */
export interface MergeOutput {
  files: Map<string, Uint8Array>;
  warnings: string[];
  packFormat: number;
}
