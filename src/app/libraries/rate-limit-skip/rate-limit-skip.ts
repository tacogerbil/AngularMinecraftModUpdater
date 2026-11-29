/** Pure helpers for the per-run item cap and the "skipped for the rate limit" queue. */

/** Items (files + pack hash items) one run may process. */
export const DEFAULT_ITEM_CAP = 290;
/** localStorage key that lowers the cap (test-only; read once at start). */
export const ITEM_CAP_STORAGE_KEY = 'mu.itemCap';

/**
 * Reads the cap. Returns the override only when it is a positive whole
 * number below the default; anything else (or no storage) gives the default.
 */
export function readItemCap(
  storage: Pick<Storage, 'getItem'> | null | undefined
): number {
  try {
    const raw = storage?.getItem(ITEM_CAP_STORAGE_KEY);
    const value = raw == null ? NaN : Number(raw);
    return Number.isInteger(value) && value > 0 && value < DEFAULT_ITEM_CAP
      ? value
      : DEFAULT_ITEM_CAP;
  } catch {
    return DEFAULT_ITEM_CAP;
  }
}

export interface CapSplit<F, H> {
  files: F[];
  hashes: H[];
  skippedFiles: F[];
  skippedHashes: H[];
}

/**
 * Splits files and hash items into what fits in `cap` and what is left over.
 * Both kinds share the cap in proportion to how many of each there are.
 */
export function splitByCap<F, H>(
  files: readonly F[],
  hashes: readonly H[],
  cap: number
): CapSplit<F, H> {
  const total = files.length + hashes.length;
  if (total <= cap) {
    return {
      files: [...files],
      hashes: [...hashes],
      skippedFiles: [],
      skippedHashes: []
    };
  }
  const hashLimit = Math.min(
    hashes.length,
    Math.floor(cap * (hashes.length / total))
  );
  const fileLimit = cap - hashLimit;
  return {
    files: files.slice(0, fileLimit),
    hashes: hashes.slice(0, hashLimit),
    skippedFiles: files.slice(fileLimit),
    skippedHashes: hashes.slice(hashLimit)
  };
}

/** Toast text for items cut from a run. */
export function skippedMessage(count: number): string {
  return `${count} skipped to avoid the rate limit — scan them below when the limit resets`;
}

/** Button text: "Scan these", or the wait while the limit has not reset. */
export function scanButtonLabel(secondsUntilReset: number | null): string {
  return secondsUntilReset && secondsUntilReset > 0
    ? `Scan these (wait ${secondsUntilReset}s)`
    : 'Scan these';
}

type NamedFile = { name: string };
type NamedHash = { name: string; modpackFile: string };

/** Items cut from a run, waiting for another round. */
export class SkipQueue<F extends NamedFile, H extends NamedHash> {
  files: F[] = [];
  hashes: H[] = [];
  /** Display names, refreshed whenever the queue changes. */
  names: string[] = [];

  get size(): number {
    return this.files.length + this.hashes.length;
  }

  add(files: readonly F[], hashes: readonly H[]): void {
    this.files.push(...files);
    this.hashes.push(...hashes);
    this.refreshNames();
  }

  has(file: F): boolean {
    return this.files.includes(file);
  }

  /** Removes and returns at most `cap` items; the rest stay queued. */
  take(cap: number): { files: F[]; hashes: H[] } {
    const split = splitByCap(this.files, this.hashes, cap);
    this.files = split.skippedFiles;
    this.hashes = split.skippedHashes;
    this.refreshNames();
    return { files: split.files, hashes: split.hashes };
  }

  clear(): void {
    this.files = [];
    this.hashes = [];
    this.names = [];
  }

  private refreshNames(): void {
    this.names = [
      ...this.files.map((file) => file.name),
      ...this.hashes.map((item) => `[${item.modpackFile}] ${item.name}`)
    ];
  }
}
