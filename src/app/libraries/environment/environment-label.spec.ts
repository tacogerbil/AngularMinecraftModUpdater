import { ProjectType, RequirementLevel } from '../modrinth/types.modrinth';
import { environmentLabel } from './environment-label';

describe('environmentLabel', () => {
  const mod = ProjectType.Mod;

  it('client-side reads Client with the monitor icon', () => {
    expect(
      environmentLabel({ environment: 'client-side', projectType: mod })
    ).toEqual({ text: 'Client', icon: 'monitor' });
  });

  it('client-server reads Client & Server', () => {
    expect(
      environmentLabel({
        environment: 'client-server',
        serverSide: RequirementLevel.Unsupported,
        projectType: mod
      })
    ).toEqual({ text: 'Client & Server', icon: 'globe' });
  });

  it('client-server with optional server side reads Client or Server', () => {
    expect(
      environmentLabel({
        environment: 'client-server',
        serverSide: RequirementLevel.Optional,
        projectType: mod
      }).text
    ).toBe('Client or Server');
  });

  it('unknown or missing environment reads Unknown without icon', () => {
    expect(
      environmentLabel({ environment: 'unknown', projectType: mod })
    ).toEqual({ text: 'Unknown', icon: 'none' });
    expect(environmentLabel({})).toEqual({ text: 'Unknown', icon: 'none' });
  });

  it('non-mod projects keep the label of their server side', () => {
    const pack = ProjectType.ResourcePack;
    expect(
      environmentLabel({
        environment: 'unknown',
        serverSide: RequirementLevel.Unsupported,
        projectType: pack
      }).text
    ).toBe('Client');
    expect(
      environmentLabel({
        serverSide: RequirementLevel.Required,
        projectType: pack
      }).text
    ).toBe('Server');
  });
});
