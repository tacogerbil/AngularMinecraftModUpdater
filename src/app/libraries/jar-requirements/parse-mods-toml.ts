import {
  DependencyKind,
  JarRequirements,
  ModDependency
} from './requirements.types';
import { extractModsToml, TomlTable } from './toml-extract';

const LOADER_NAMES: Record<string, string> = {
  neoforge: 'NeoForge',
  forge: 'Forge'
};

/**
 * Parses the text of `neoforge.mods.toml` or `mods.toml`.
 *
 * @param text File content.
 * @param source Path inside the jar, copied to the result.
 * @returns The declared requirements. Never throws; a file without the
 *   expected keys gives an empty result.
 */
export function parseModsToml(text: string, source: string): JarRequirements {
  const data = extractModsToml(text);
  const result: JarRequirements = { source, mods: [] };
  const lang = data.top['loaderVersion'];
  if (typeof lang === 'string') result.languageLoader = lang;
  for (const dep of data.dependencies) {
    const modId = dep.table['modId'];
    if (typeof modId !== 'string') continue;
    const range = rangeOf(dep.table);
    if (modId === 'minecraft') {
      result.minecraft = range;
    } else if (LOADER_NAMES[modId]) {
      result.loader = { name: LOADER_NAMES[modId], range };
    } else {
      result.mods.push(toModDependency(modId, range, dep.table));
    }
  }
  return result;
}

function rangeOf(table: TomlTable): string {
  const range = table['versionRange'];
  return typeof range === 'string' && range !== '' ? range : '*';
}

function toModDependency(
  id: string,
  range: string,
  table: TomlTable
): ModDependency {
  return { id, range, kind: kindOf(table) };
}

function kindOf(table: TomlTable): DependencyKind {
  const type = table['type'];
  if (typeof type === 'string') {
    const lower = type.toLowerCase();
    if (
      lower === 'optional' ||
      lower === 'incompatible' ||
      lower === 'discouraged'
    ) {
      return lower;
    }
    return 'required';
  }
  return table['mandatory'] === false ? 'optional' : 'required';
}
