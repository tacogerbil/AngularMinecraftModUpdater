/** How strongly a jar needs (or rejects) another mod. */
export type DependencyKind =
  'required' | 'optional' | 'incompatible' | 'discouraged';

/** One mod dependency declared by a jar. */
export interface ModDependency {
  id: string;
  /** Version range exactly as written in the jar (may hold `${...}`). */
  range: string;
  kind: DependencyKind;
}

/** What a jar's metadata file declares it needs. */
export interface JarRequirements {
  /** Metadata file the data came from, e.g. `META-INF/neoforge.mods.toml`. */
  source: string;
  /** Mod loader itself, e.g. `NeoForge` with `[21.1.77,)`. */
  loader?: { name: string; range: string };
  /** Language loader range (`loaderVersion` in mods.toml), e.g. `[4,)`. */
  languageLoader?: string;
  /** Minecraft version range. */
  minecraft?: string;
  mods: ModDependency[];
}
