import { CurseforgeFile, CurseforgeMod } from '../curseforge/types.curseforge';
import { ModrinthProject, ModrinthVersion } from '../modrinth/types.modrinth';
import { DepEdge, ModRecord, Placeholder } from './types';

/** CurseForge `relationType` values that become links (3, 2, 5). */
const CF_RELATION: Record<number, DepEdge['type']> = {
  3: 'required',
  2: 'optional',
  5: 'incompatible'
};

/** CurseForge class id of mods; resource packs, shaders etc. use others. */
const CF_MOD_CLASS_ID = 6;

export const modrinthId = (projectId: string) => `mr:${projectId}`;
export const curseforgeId = (modId: number) => `cf:${modId}`;

/**
 * Record for a Modrinth version. `embedded` dependencies are ignored (already
 * bundled in the jar), as are ones without a project id.
 */
export function modrinthRecord(
  version: ModrinthVersion,
  project: ModrinthProject | null
): ModRecord {
  const deps: DepEdge[] = [];
  for (const dep of version.dependencies ?? []) {
    if (!dep.project_id || dep.dependency_type === 'embedded') continue;
    deps.push({
      target: modrinthId(dep.project_id),
      type: dep.dependency_type
    });
  }
  return {
    id: modrinthId(version.project_id),
    aliases: [],
    name: project?.title ?? version.name,
    url: `https://modrinth.com/project/${version.project_id}`,
    isLibrary: isOnlyCategory(project?.categories ?? [], 'library'),
    isMod: !project || project.project_type === 'mod',
    deps
  };
}

/**
 * Record for a CurseForge file. Embedded libraries, tools and includes are
 * ignored.
 *
 * @param aliasId Id of the same mod elsewhere (a Modrinth match), if known.
 *   The node then gets that id and this CurseForge id becomes an alias.
 * @param modrinthProject The same mod on Modrinth, if known. Its categories
 *   decide the library check (Modrinth tags are more precise).
 */
export function curseforgeRecord(
  file: CurseforgeFile,
  mod: CurseforgeMod | null,
  aliasId?: string,
  modrinthProject: ModrinthProject | null = null
): ModRecord {
  const deps: DepEdge[] = [];
  for (const dep of file.dependencies ?? []) {
    const type = CF_RELATION[dep.relationType];
    if (type) deps.push({ target: curseforgeId(dep.modId), type });
  }
  const own = curseforgeId(file.modId);
  return {
    id: aliasId ?? own,
    aliases: aliasId ? [own] : [],
    name: mod?.name ?? file.displayName,
    url: mod?.links?.websiteUrl ?? curseforgeProjectUrl(file.modId),
    isLibrary: modrinthProject
      ? isOnlyCategory(modrinthProject.categories ?? [], 'library')
      : isCurseforgeLibrary(mod),
    isMod: !mod || mod.classId === undefined || mod.classId === CF_MOD_CLASS_ID,
    deps
  };
}

/**
 * True when `category` is the project's only category. A mod tagged
 * "library" next to e.g. "cosmetic" (Continuity, REI) is a mod people
 * install for itself, not a pure library.
 */
export function isOnlyCategory(
  categories: string[],
  category: string
): boolean {
  return categories.length > 0 && categories.every((c) => c === category);
}

/** Pure library: CurseForge's "API and Library" is its only category. */
export function isCurseforgeLibrary(mod: CurseforgeMod | null): boolean {
  const names = (mod?.categories ?? []).map((c) => c.name.toLowerCase());
  return isOnlyCategory(names, 'api and library');
}

/** Page URL that CurseForge redirects to the project, from the id alone. */
export function curseforgeProjectUrl(modId: number): string {
  return `https://www.curseforge.com/projects/${modId}`;
}

export function modrinthPlaceholder(project: ModrinthProject): Placeholder {
  return {
    name: project.title,
    url: `https://modrinth.com/project/${project.id}`
  };
}

export function curseforgePlaceholder(mod: CurseforgeMod): Placeholder {
  return {
    name: mod.name,
    url: mod.links?.websiteUrl ?? curseforgeProjectUrl(mod.id)
  };
}
