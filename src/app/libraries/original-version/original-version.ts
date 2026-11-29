import { CurseforgeFile } from '../curseforge/types.curseforge';
import { sha1OfCurseforgeFile } from '../curseforge/cf-pack';
import { ModrinthVersion } from '../modrinth/types.modrinth';
import { loaderDisplayName } from '../loader-fallback/loader-fallback';

/** What the input (jar or pack entry) had, shown on the card to judge the update. */
export interface OriginalVersion {
  fileName: string;
  mcVersions?: string[];
  loaders?: string[];
  /** 'release' | 'beta' | 'alpha'; only shown when not 'release'. */
  releaseType?: string;
  sha1?: string;
  cfFileId?: number;
}

/** The selected version of a card, as far as the comparison needs it. */
export interface ShownVersion {
  id: string;
  files: { filename: string; hashes: { sha1: string } }[];
}

const CF_RELEASE_TYPES: Record<number, string> = {
  1: 'release',
  2: 'beta',
  3: 'alpha'
};
const CF_LOADER_TAGS = ['forge', 'fabric', 'neoforge', 'quilt'];
const MC_VERSION = /^\d+\.\d+(\.\d+)?$/;

/** Original of a CurseForge file (pack entries): name, MC versions, loaders, release type. */
export function originalFromCurseforgeFile(
  file: CurseforgeFile
): OriginalVersion {
  const tags = file.gameVersions ?? [];
  return {
    fileName: file.fileName,
    mcVersions: tags.filter((t) => MC_VERSION.test(t)),
    loaders: tags.filter((t) => CF_LOADER_TAGS.includes(t.toLowerCase())),
    releaseType: CF_RELEASE_TYPES[file.releaseType],
    sha1: sha1OfCurseforgeFile(file) ?? undefined,
    cfFileId: file.id
  };
}

/** Fills the parts the Modrinth version of the same file knows (no new request). */
export function enrichFromModrinth(
  original: OriginalVersion,
  version: ModrinthVersion
): OriginalVersion {
  return {
    ...original,
    mcVersions: original.mcVersions?.length
      ? original.mcVersions
      : version.game_versions.filter((v) => MC_VERSION.test(v)),
    loaders: original.loaders?.length ? original.loaders : version.loaders,
    releaseType: original.releaseType ?? version.version_type
  };
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** "1.20.1", "1.20.1, 1.20.2" or "1.20–1.20.4" when there are more than two. */
function mcLabel(versions: string[]): string {
  const sorted = [...new Set(versions)].sort(compareVersions);
  if (sorted.length <= 2) return sorted.join(', ');
  return `${sorted[0]}–${sorted[sorted.length - 1]}`;
}

/** True when the shown version is the same file as the original. */
export function isUnchanged(
  original: OriginalVersion,
  shown: ShownVersion
): boolean {
  return (
    shown.files.some((f) => f.filename === original.fileName) ||
    (original.cfFileId != null && String(original.cfFileId) === shown.id) ||
    (!!original.sha1 &&
      shown.files.some((f) => f.hashes.sha1 === original.sha1))
  );
}

/**
 * The line under the mod name: "(was: file.jar · MC 1.20.1 · Forge · beta)",
 * with "· unchanged" when the shown file is the original. Null without an original.
 */
export function describeOriginal(
  original: OriginalVersion | undefined,
  shown: ShownVersion | undefined
): string | null {
  if (!original?.fileName) return null;
  const parts = [original.fileName];
  if (original.mcVersions?.length) {
    parts.push(`MC ${mcLabel(original.mcVersions)}`);
  }
  if (original.loaders?.length) {
    parts.push(
      [...new Set(original.loaders.map(loaderDisplayName))].join(', ')
    );
  }
  if (original.releaseType && original.releaseType !== 'release') {
    parts.push(original.releaseType);
  }
  if (shown && isUnchanged(original, shown)) parts.push('unchanged');
  return `(was: ${parts.join(' · ')})`;
}
