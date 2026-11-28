/**
 * Pure logic for "no build for my loader": find builds of the selected
 * Minecraft version on another loader (for example Fabric mods on NeoForge
 * with Sinytra Connector).
 */

const FALLBACK_ORDER: Record<string, string[]> = {
  neoforge: ['fabric', 'quilt'],
  forge: ['fabric', 'quilt'],
  fabric: ['neoforge', 'forge'],
  quilt: ['neoforge', 'forge']
};

const DISPLAY_NAMES: Record<string, string> = {
  fabric: 'Fabric',
  quilt: 'Quilt',
  forge: 'Forge',
  neoforge: 'NeoForge'
};

/** Loaders to try, best first, when the selected loader has no build (lower-case ids). */
export function fallbackLoaders(selectedLoader: string): string[] {
  return FALLBACK_ORDER[selectedLoader.toLowerCase()] ?? [];
}

/** "neoforge" -> "NeoForge"; unknown ids are returned unchanged. */
export function loaderDisplayName(loader: string): string {
  return DISPLAY_NAMES[loader.toLowerCase()] ?? loader;
}

/** Label for a card, e.g. "Fabric build for 1.21.1 — you selected NeoForge". */
export function describeOtherLoader(
  foundLoader: string,
  mcVersion: string,
  selectedLoader: string
): string {
  return `${loaderDisplayName(foundLoader)} build for ${mcVersion} — you selected ${loaderDisplayName(selectedLoader)}`;
}

export interface FallbackPick<T> {
  /** Lower-case id of the loader that was picked. */
  loader: string;
  /** Only the items of that loader for exactly the wanted MC version, input order kept. */
  items: T[];
}

/** Items built for exactly `mcVersion` ("1.21.1" is not "1.21.10") on `loader`, input order kept. */
export function filterBuilds<T>(
  loader: string,
  mcVersion: string,
  items: ReadonlyArray<T>,
  loadersOf: (item: T) => string[],
  versionsOf: (item: T) => string[]
): T[] {
  return items.filter(
    (item) =>
      versionsOf(item).includes(mcVersion) &&
      loadersOf(item)
        .map((l) => l.toLowerCase())
        .includes(loader.toLowerCase())
  );
}

/**
 * Picks the first fallback loader that has an item for exactly `mcVersion`
 * and returns that loader's items. Null when no fallback loader has one.
 * @param selectedLoader The loader the user selected
 * @param mcVersion Selected Minecraft version (exact match)
 * @param items Candidate builds (Modrinth versions, CurseForge file indexes, ...)
 * @param loadersOf Lower-case loader ids of an item
 * @param versionsOf Minecraft versions of an item
 */
export function pickFallbackBuilds<T>(
  selectedLoader: string,
  mcVersion: string,
  items: ReadonlyArray<T>,
  loadersOf: (item: T) => string[],
  versionsOf: (item: T) => string[]
): FallbackPick<T> | null {
  for (const loader of fallbackLoaders(selectedLoader)) {
    const found = filterBuilds(loader, mcVersion, items, loadersOf, versionsOf);
    if (found.length > 0) return { loader, items: found };
  }
  return null;
}

export interface DependencyRef {
  project_id?: string | null;
  dependency_type: string;
}

/**
 * Required dependencies of other-loader mods, grouped by the loader of the
 * mod that needs them. Each project appears once (first loader wins) and
 * projects in `exclude` are skipped.
 * @returns loader id -> project ids
 */
export function collectDependencyIds(
  mods: ReadonlyArray<{ loader: string; dependencies: DependencyRef[] }>,
  exclude: ReadonlySet<string>
): Map<string, string[]> {
  const seen = new Set(exclude);
  const byLoader = new Map<string, string[]>();
  for (const mod of mods) {
    for (const dep of mod.dependencies) {
      const id = dep.project_id;
      if (dep.dependency_type !== 'required' || !id || seen.has(id)) continue;
      seen.add(id);
      byLoader.set(mod.loader, [...(byLoader.get(mod.loader) ?? []), id]);
    }
  }
  return byLoader;
}

const FABRIC_API_IDS = ['P7dR8mSH', '306612'];

/** Hint for special dependencies of other-loader mods; null for most. */
export function dependencyNote(projectId: string): string | null {
  return FABRIC_API_IDS.includes(projectId)
    ? 'With Sinytra Connector, use Forgified Fabric API instead'
    : null;
}

/** Modrinth project of Forgified Fabric API (Fabric API for Sinytra Connector on Forge/NeoForge). */
export const FORGIFIED_FABRIC_API_ID = 'Aqlf1Shp';
export const FORGIFIED_LABEL = 'Replaces Fabric API (for Sinytra Connector)';

/**
 * Id of the project that replaces `projectId` for the selected loader, or
 * null. Only Fabric API on NeoForge/Forge is replaced (Forgified Fabric API).
 */
export function connectorReplacement(
  projectId: string,
  selectedLoader: string
): string | null {
  const forgeFamily = ['neoforge', 'forge'].includes(
    selectedLoader.toLowerCase()
  );
  return forgeFamily && FABRIC_API_IDS.includes(projectId)
    ? FORGIFIED_FABRIC_API_ID
    : null;
}
