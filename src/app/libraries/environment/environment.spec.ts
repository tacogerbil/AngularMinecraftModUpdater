import {
  classifyEnvironment,
  classifyFromCurseforgeTags,
  groupByResultGroup
} from './environment';
import { ProjectType, RequirementLevel } from '../modrinth/types.modrinth';

describe('classifyEnvironment', () => {
  const mod = ProjectType.Mod;

  it('Modrinth server unsupported is client-side', () => {
    expect(
      classifyEnvironment({
        projectType: mod,
        modrinthServerSide: RequirementLevel.Unsupported
      })
    ).toBe('client-side');
  });

  it('Modrinth server required/optional is client-server', () => {
    for (const level of [
      RequirementLevel.Required,
      RequirementLevel.Optional
    ]) {
      expect(
        classifyEnvironment({ projectType: mod, modrinthServerSide: level })
      ).toBe('client-server');
    }
  });

  it('Modrinth info wins over Curseforge tags', () => {
    expect(
      classifyEnvironment({
        projectType: mod,
        modrinthServerSide: RequirementLevel.Optional,
        cfGameVersions: ['Client']
      })
    ).toBe('client-server');
  });

  it('falls back to Curseforge tags without a Modrinth project', () => {
    expect(
      classifyEnvironment({ projectType: mod, cfGameVersions: ['Client'] })
    ).toBe('client-side');
    expect(
      classifyEnvironment({
        projectType: mod,
        modrinthServerSide: null,
        cfGameVersions: ['1.21.1', 'Fabric', 'Server']
      })
    ).toBe('client-server');
  });

  it('is unknown without any information', () => {
    expect(classifyEnvironment({ projectType: mod })).toBe('unknown');
    expect(
      classifyEnvironment({ projectType: mod, cfGameVersions: ['1.21.1'] })
    ).toBe('unknown');
  });

  it('is unknown for non-mod project types', () => {
    expect(
      classifyEnvironment({
        projectType: ProjectType.ResourcePack,
        modrinthServerSide: RequirementLevel.Unsupported
      })
    ).toBe('unknown');
  });
});

describe('classifyFromCurseforgeTags', () => {
  it('Client and Server together is client-server', () => {
    expect(classifyFromCurseforgeTags(['Client', 'Server'])).toBe(
      'client-server'
    );
  });
});

describe('groupByResultGroup', () => {
  it('splits by environment and puts non-mods into other', () => {
    const mk = (type: ProjectType, environment?: any) => ({
      project: { project_type: type },
      environment
    });
    const a = mk(ProjectType.Mod, 'client-side');
    const b = mk(ProjectType.Mod, 'client-server');
    const c = mk(ProjectType.Mod);
    const d = mk(ProjectType.Shader, 'client-side');
    const groups = groupByResultGroup([a, b, c, d]);
    expect(groups['client-side']).toEqual([a]);
    expect(groups['client-server']).toEqual([b]);
    expect(groups['unknown']).toEqual([c]);
    expect(groups['other']).toEqual([d]);
  });
});
