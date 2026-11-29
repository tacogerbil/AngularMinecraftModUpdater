import {
  declaredOverlayDirs,
  matchingOverlayDirs,
  resolveTargetPackFormat
} from './pack-format';
import { MergeOutput, MergePackData } from './types';

const TEXT_DECODER = new TextDecoder('utf-8');
const TEXT_ENCODER = new TextEncoder();

const LANG_RE = /^assets\/[^/]+\/lang\/[^/]+\.json$/i;
const SOUNDS_RE = /^assets\/[^/]+\/sounds\.json$/i;
const ATLAS_RE = /^assets\/[^/]+\/atlases\/.+\.json$/i;
const FONT_RE = /^assets\/[^/]+\/font\/.+\.json$/i;

/**
 * Merges resource packs into one pure file map for a single target `pack_format`.
 * Per pack, matching overlays are resolved onto that pack's root first (in
 * `pack.mcmeta` array order, dropping non-matching overlays), then resolved packs
 * are merged bottom -> top (`packsTopToBottom[0]` has highest priority).
 * Combines lang, sounds.json, atlases, font, and builds one overlay-free `pack.mcmeta`.
 */
export function mergeResourcePacks(
  packsTopToBottom: MergePackData[],
  targetMcVersion?: string | null
): MergeOutput {
  const { packFormat } = resolveTargetPackFormat(
    packsTopToBottom.map((p) => p.mcmeta),
    targetMcVersion
  );
  const files = new Map<string, Uint8Array>();
  const warnings: string[] = [];
  const bottomToTop = [...packsTopToBottom].reverse();

  for (const pack of bottomToTop) {
    const resolved = resolvePackOverlays(pack, packFormat, warnings);
    mergeFileMap(resolved, files, pack.name, warnings);
  }

  const packPng = packsTopToBottom.find((p) => p.packPng)?.packPng ?? null;
  if (packPng) files.set('pack.png', packPng);

  const mcmetaJson = buildMergedMcmeta(packsTopToBottom, packFormat);
  files.set('pack.mcmeta', TEXT_ENCODER.encode(mcmetaJson));

  return { files, warnings, packFormat };
}

/**
 * Resolves a single pack's files for `targetFormat`: starts from its root files
 * (excluding all declared overlay folders), then applies matching overlay entries
 * in `pack.mcmeta` array order onto root paths. Non-matching overlays are dropped.
 */
function resolvePackOverlays(
  pack: MergePackData,
  targetFormat: number,
  warnings: string[]
): Map<string, Uint8Array> {
  const declaredDirs = declaredOverlayDirs(pack.mcmeta);
  const matchingDirs = matchingOverlayDirs(pack.mcmeta, targetFormat);
  const resolved = new Map<string, Uint8Array>();

  for (const [rawPath, bytes] of pack.files) {
    const path = normalizePath(rawPath);
    if (!isAssetRootFile(path) || isInOverlayDir(path, declaredDirs)) continue;
    resolved.set(path, bytes);
  }

  for (const dir of matchingDirs) {
    const prefix = `${dir}/`;
    for (const [rawPath, bytes] of pack.files) {
      const path = normalizePath(rawPath);
      if (!path.startsWith(prefix) || path.endsWith('/')) continue;
      const targetPath = path.slice(prefix.length);
      if (!isAssetRootFile(targetPath)) continue;
      applyFile(resolved, targetPath, bytes, pack.name, warnings);
    }
  }

  return resolved;
}

/** Merges all resolved files of one pack into the accumulated `files` map. */
function mergeFileMap(
  packFiles: Map<string, Uint8Array>,
  target: Map<string, Uint8Array>,
  packName: string,
  warnings: string[]
): void {
  for (const [path, bytes] of packFiles) {
    applyFile(target, path, bytes, packName, warnings);
  }
}

function applyFile(
  target: Map<string, Uint8Array>,
  path: string,
  bytes: Uint8Array,
  packName: string,
  warnings: string[]
): void {
  const existing = target.get(path);
  if (!existing) {
    target.set(path, bytes);
    return;
  }
  target.set(path, mergeFileBytes(path, existing, bytes, packName, warnings));
}

function isAssetRootFile(path: string): boolean {
  return (
    !!path &&
    !path.endsWith('/') &&
    path !== 'pack.mcmeta' &&
    path !== 'pack.png'
  );
}

function isInOverlayDir(path: string, dirs: Set<string>): boolean {
  for (const dir of dirs) {
    if (path.startsWith(`${dir}/`)) return true;
  }
  return false;
}

/** Applies Minecraft's special JSON merge rules or falls back to plain replace. */
function mergeFileBytes(
  path: string,
  lower: Uint8Array,
  higher: Uint8Array,
  higherPackName: string,
  warnings: string[]
): Uint8Array {
  if (LANG_RE.test(path)) {
    return mergeJson(
      path,
      lower,
      higher,
      higherPackName,
      warnings,
      mergeLangObjects
    );
  }
  if (SOUNDS_RE.test(path)) {
    return mergeJson(
      path,
      lower,
      higher,
      higherPackName,
      warnings,
      mergeSoundsObjects
    );
  }
  if (ATLAS_RE.test(path)) {
    return mergeJson(
      path,
      lower,
      higher,
      higherPackName,
      warnings,
      mergeAtlasObjects
    );
  }
  if (FONT_RE.test(path)) {
    return mergeJson(
      path,
      lower,
      higher,
      higherPackName,
      warnings,
      mergeFontObjects
    );
  }
  return higher;
}

function mergeJson(
  path: string,
  lower: Uint8Array,
  higher: Uint8Array,
  higherPackName: string,
  warnings: string[],
  combiner: (
    low: Record<string, unknown>,
    high: Record<string, unknown>
  ) => Record<string, unknown>
): Uint8Array {
  let lowObj: unknown;
  let highObj: unknown;
  try {
    lowObj = JSON.parse(TEXT_DECODER.decode(lower));
    highObj = JSON.parse(TEXT_DECODER.decode(higher));
  } catch {
    warnings.push(
      `${path}: invalid JSON while merging ${higherPackName} (higher file kept)`
    );
    return higher;
  }
  if (!isPlainObject(lowObj) || !isPlainObject(highObj)) {
    warnings.push(
      `${path}: non-object JSON while merging ${higherPackName} (higher file kept)`
    );
    return higher;
  }
  return TEXT_ENCODER.encode(
    JSON.stringify(combiner(lowObj, highObj), null, 2)
  );
}

/** `assets/<ns>/lang/*.json`: merge keys, higher pack wins per key. */
function mergeLangObjects(
  low: Record<string, unknown>,
  high: Record<string, unknown>
): Record<string, unknown> {
  return { ...low, ...high };
}

/**
 * `assets/<ns>/sounds.json`: per sound event, higher wins; if higher has
 * `replace: false` or omits `replace`, append its `sounds` to lower's list.
 */
function mergeSoundsObjects(
  low: Record<string, unknown>,
  high: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...low };
  for (const [event, rawHigh] of Object.entries(high)) {
    const rawLow = out[event];
    if (
      !isPlainObject(rawHigh) ||
      !isPlainObject(rawLow) ||
      rawHigh['replace'] === true
    ) {
      out[event] = rawHigh;
      continue;
    }
    const lowSounds = Array.isArray(rawLow['sounds']) ? rawLow['sounds'] : [];
    const highSounds = Array.isArray(rawHigh['sounds'])
      ? rawHigh['sounds']
      : [];
    const merged: Record<string, unknown> = {
      ...rawLow,
      ...rawHigh,
      sounds: [...lowSounds, ...highSounds]
    };
    if (rawLow['replace'] === true) merged['replace'] = true;
    out[event] = merged;
  }
  return out;
}

/** `assets/<ns>/atlases/*.json`: combine `sources` bottom -> top (later overrides earlier). */
function mergeAtlasObjects(
  low: Record<string, unknown>,
  high: Record<string, unknown>
): Record<string, unknown> {
  const lowSources = Array.isArray(low['sources']) ? low['sources'] : [];
  const highSources = Array.isArray(high['sources']) ? high['sources'] : [];
  return { ...low, ...high, sources: [...lowSources, ...highSources] };
}

/** `assets/<ns>/font/*.json`: combine `providers` top -> bottom (first provider wins in MC). */
function mergeFontObjects(
  low: Record<string, unknown>,
  high: Record<string, unknown>
): Record<string, unknown> {
  const lowProviders = Array.isArray(low['providers']) ? low['providers'] : [];
  const highProviders = Array.isArray(high['providers'])
    ? high['providers']
    : [];
  return { ...low, ...high, providers: [...highProviders, ...lowProviders] };
}

function buildMergedMcmeta(
  packsTopToBottom: MergePackData[],
  packFormat: number
): string {
  const names = packsTopToBottom.map((p) => p.name).join(', ');
  const doc = {
    pack: {
      pack_format: packFormat,
      supported_formats: {
        min_inclusive: packFormat,
        max_inclusive: packFormat
      },
      description: `Merged: ${names}`
    }
  };
  return JSON.stringify(doc, null, 2);
}

function normalizePath(raw: string): string {
  return raw.replace(/^\/+/, '');
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
