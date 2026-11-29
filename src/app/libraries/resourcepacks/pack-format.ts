import { FormatRange, PackMcmeta, PackOverlayEntry } from './types';

/** Default resource pack format fallback (Minecraft 1.21 / 1.21.1). */
export const DEFAULT_PACK_FORMAT = 34;

/**
 * Minecraft Java Edition server resource pack size limit since 1.18: 250 MiB.
 * Source: https://minecraft.wiki/w/Server.properties#resource-pack
 */
export const SERVER_PACK_SIZE_LIMIT_BYTES = 250 * 1024 * 1024;

/**
 * Resource pack `pack_format` numbers by Minecraft Java Edition release.
 * Source: https://minecraft.wiki/w/Pack_format#List_of_resource_pack_formats
 */
const MC_VERSION_PACK_FORMAT: Record<string, number> = {
  '1.18': 8,
  '1.18.1': 8,
  '1.18.2': 8,
  '1.19': 9,
  '1.19.1': 9,
  '1.19.2': 9,
  '1.19.3': 12,
  '1.19.4': 13,
  '1.20': 15,
  '1.20.1': 15,
  '1.20.2': 18,
  '1.20.3': 22,
  '1.20.4': 22,
  '1.20.5': 32,
  '1.20.6': 32,
  '1.21': 34,
  '1.21.1': 34,
  '1.21.2': 42,
  '1.21.3': 42,
  '1.21.4': 46,
  '1.21.5': 55,
  '1.21.6': 63,
  '1.21.7': 64,
  '1.21.8': 64
};

/** Returns the resource pack `pack_format` for a Minecraft version, or null if unknown. */
export function packFormatForMcVersion(
  version: string | null | undefined
): number | null {
  if (!version) return null;
  const trimmed = version.trim();
  return MC_VERSION_PACK_FORMAT[trimmed] ?? null;
}

/** Parses a `FormatRange` value into a `{ min, max }` pair, or null if invalid. */
export function parseFormatRange(
  raw: unknown
): { min: number; max: number } | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { min: raw, max: raw };
  }
  if (Array.isArray(raw) && raw.length === 2) {
    const [a, b] = raw;
    if (typeof a === 'number' && typeof b === 'number') {
      return { min: Math.min(a, b), max: Math.max(a, b) };
    }
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const min = obj['min_inclusive'];
    const max = obj['max_inclusive'];
    if (typeof min === 'number' && typeof max === 'number') {
      return { min: Math.min(min, max), max: Math.max(min, max) };
    }
  }
  return null;
}

/** Strips Minecraft section-sign formatting codes (e.g. `§a`, `§l`) from text. */
export function stripMcFormatting(text: string): string {
  return text.replace(/§[0-9a-fk-or]/gi, '').trim();
}

/** Extracts plain text from a `pack.mcmeta` description (string, array, or text component). */
function extractDescription(raw: unknown): string | null {
  if (typeof raw === 'string') return stripMcFormatting(raw) || null;
  if (Array.isArray(raw)) {
    const joined = raw.map((item) => extractDescription(item) ?? '').join('');
    return stripMcFormatting(joined) || null;
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const base = typeof obj['text'] === 'string' ? obj['text'] : '';
    const extra = Array.isArray(obj['extra'])
      ? (extractDescription(obj['extra']) ?? '')
      : '';
    return stripMcFormatting(base + extra) || null;
  }
  return null;
}

/** Parses `pack.mcmeta` JSON text into a normalized `PackMcmeta`, or null on invalid JSON. */
export function parsePackMcmeta(rawJson: string): PackMcmeta | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const root = parsed as Record<string, unknown>;
  const pack = (
    root['pack'] && typeof root['pack'] === 'object' ? root['pack'] : {}
  ) as Record<string, unknown>;
  const packFormat =
    typeof pack['pack_format'] === 'number' ? pack['pack_format'] : null;
  const supportedFormats = parseFormatRange(pack['supported_formats']);
  const description = extractDescription(pack['description']);
  const overlays = parseOverlays(root['overlays']);
  return { packFormat, supportedFormats, description, overlays };
}

/** Extracts valid overlay entries from the `overlays` block of `pack.mcmeta`. */
function parseOverlays(raw: unknown): PackOverlayEntry[] {
  if (!raw || typeof raw !== 'object') return [];
  const entries = (raw as Record<string, unknown>)['entries'];
  if (!Array.isArray(entries)) return [];
  const out: PackOverlayEntry[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const dir = rec['directory'];
    const formats = extractOverlayFormats(rec);
    if (typeof dir === 'string' && dir.trim() && formats) {
      out.push({ directory: dir.trim(), formats });
    }
  }
  return out;
}

/** Extracts `formats` (or 1.21.9+ `min_format`/`max_format`) from an overlay entry. */
function extractOverlayFormats(
  rec: Record<string, unknown>
): FormatRange | null {
  const formats = rec['formats'] as FormatRange | undefined;
  if (parseFormatRange(formats)) return formats!;
  const min = parseMajorFormat(rec['min_format']);
  const max = parseMajorFormat(rec['max_format']);
  if (min !== null && max !== null) {
    return {
      min_inclusive: Math.min(min, max),
      max_inclusive: Math.max(min, max)
    };
  }
  return null;
}

function parseMajorFormat(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (
    Array.isArray(raw) &&
    typeof raw[0] === 'number' &&
    Number.isFinite(raw[0])
  ) {
    return raw[0];
  }
  return null;
}

/** Strips leading/trailing slashes from an overlay directory name. */
export function normalizeOverlayDir(directory: string): string {
  return directory.replace(/^\/+|\/+$/g, '');
}

/** Returns true when `targetFormat` falls inside `range` (inclusive). */
export function formatInRange(
  targetFormat: number,
  range: FormatRange
): boolean {
  const parsed = parseFormatRange(range);
  return (
    parsed !== null && targetFormat >= parsed.min && targetFormat <= parsed.max
  );
}

/** Returns all declared overlay directory names (normalized) for a pack. */
export function declaredOverlayDirs(mcmeta: PackMcmeta | null): Set<string> {
  const dirs = new Set<string>();
  for (const entry of mcmeta?.overlays ?? []) {
    const dir = normalizeOverlayDir(entry.directory);
    if (dir) dirs.add(dir);
  }
  return dirs;
}

/**
 * Returns overlay directories matching `targetFormat` in `pack.mcmeta` array order
 * (first -> last; Minecraft applies overlays sequentially on top of the pack root,
 * so later matching entries override earlier ones).
 * Source: https://minecraft.wiki/w/Resource_pack#pack.mcmeta
 */
export function matchingOverlayDirs(
  mcmeta: PackMcmeta | null,
  targetFormat: number
): string[] {
  const dirs: string[] = [];
  for (const entry of mcmeta?.overlays ?? []) {
    const dir = normalizeOverlayDir(entry.directory);
    if (dir && formatInRange(targetFormat, entry.formats)) {
      dirs.push(dir);
    }
  }
  return dirs;
}

/**
 * Resolves the target `pack_format` from the selected Minecraft version,
 * falling back to the highest-priority pack's `pack_format` (or `DEFAULT_PACK_FORMAT`).
 */
export function resolveTargetPackFormat(
  mcmetasTopToBottom: (PackMcmeta | null)[],
  targetMcVersion?: string | null
): { packFormat: number; fromMcVersion: boolean } {
  const fromMc = packFormatForMcVersion(targetMcVersion);
  if (fromMc !== null) return { packFormat: fromMc, fromMcVersion: true };
  for (const meta of mcmetasTopToBottom) {
    if (meta?.packFormat !== null && meta?.packFormat !== undefined) {
      return { packFormat: meta.packFormat, fromMcVersion: false };
    }
  }
  return { packFormat: DEFAULT_PACK_FORMAT, fromMcVersion: false };
}
