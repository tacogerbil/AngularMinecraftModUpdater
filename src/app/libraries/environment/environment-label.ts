import { ProjectType, RequirementLevel } from '../modrinth/types.modrinth';
import { Environment } from './environment';

/** What a mod card shows for the environment. */
export interface EnvironmentLabel {
  text: string;
  /** Icon to draw next to the text; `none` for unknown. */
  icon: 'globe' | 'monitor' | 'none';
}

/**
 * Decides the card label from the classified environment.
 *
 * Non-mod projects (resource packs, shaders) have no classification, so
 * they keep the label of the project's own `server_side`.
 */
export function environmentLabel(input: {
  environment?: Environment;
  serverSide?: RequirementLevel;
  projectType?: ProjectType;
}): EnvironmentLabel {
  const { environment, serverSide, projectType } = input;
  if (projectType !== undefined && projectType !== ProjectType.Mod) {
    return projectLabel(serverSide);
  }
  if (environment === 'client-side') {
    return { text: 'Client', icon: 'monitor' };
  }
  if (environment === 'client-server') {
    const optional = serverSide === RequirementLevel.Optional;
    return {
      text: optional ? 'Client or Server' : 'Client & Server',
      icon: 'globe'
    };
  }
  return { text: 'Unknown', icon: 'none' };
}

function projectLabel(serverSide?: RequirementLevel): EnvironmentLabel {
  if (serverSide === RequirementLevel.Required) {
    return { text: 'Server', icon: 'globe' };
  }
  if (serverSide === RequirementLevel.Optional) {
    return { text: 'Client or Server', icon: 'globe' };
  }
  return { text: 'Client', icon: 'monitor' };
}
