import { ProjectType, RequirementLevel } from '../modrinth/types.modrinth';

/** Where a mod has to be installed. */
export type Environment = 'client-side' | 'client-server' | 'unknown';

/** Section a result belongs to in the results list. */
export type ResultGroup = Environment | 'other';

export interface EnvironmentInput {
  projectType: ProjectType;
  /**
   * `server_side` of a real Modrinth project. Leave undefined when there is
   * no Modrinth project: converted Curseforge/GitHub projects carry made-up
   * defaults that must not be passed here.
   */
  modrinthServerSide?: RequirementLevel | null;
  /** `gameVersions` tags of the Curseforge file ("Client", "Server", ...). */
  cfGameVersions?: string[];
}

/**
 * Classifies a mod as client-side only or client-and-server.
 *
 * Modrinth info wins. Without it the Curseforge side tags decide:
 * only "Client" is client-side, any "Server" tag is client-server, no
 * tags means unknown. Non-mod project types are always `unknown`
 * (callers group them separately by project type).
 */
export function classifyEnvironment(input: EnvironmentInput): Environment {
  if (input.projectType !== ProjectType.Mod) return 'unknown';

  if (input.modrinthServerSide != null) {
    return input.modrinthServerSide === RequirementLevel.Unsupported
      ? 'client-side'
      : 'client-server';
  }
  return classifyFromCurseforgeTags(input.cfGameVersions ?? []);
}

/** Classifies by the "Client"/"Server" tags of a Curseforge file. */
export function classifyFromCurseforgeTags(
  gameVersions: string[]
): Environment {
  const hasClient = gameVersions.includes('Client');
  const hasServer = gameVersions.includes('Server');
  if (hasServer) return 'client-server';
  return hasClient ? 'client-side' : 'unknown';
}

/** Result group of a mod: mods by environment, everything else as `other`. */
export function resultGroupOf(mod: {
  environment?: Environment;
  project: { project_type: ProjectType };
}): ResultGroup {
  if (mod.project.project_type !== ProjectType.Mod) return 'other';
  return mod.environment ?? 'unknown';
}

/** Splits mods into the four result groups, keeping their order. */
export function groupByResultGroup<
  T extends {
    environment?: Environment;
    project: { project_type: ProjectType };
  }
>(mods: T[]): Record<ResultGroup, T[]> {
  const groups: Record<ResultGroup, T[]> = {
    'client-side': [],
    'client-server': [],
    unknown: [],
    other: []
  };
  for (const mod of mods) groups[resultGroupOf(mod)].push(mod);
  return groups;
}
