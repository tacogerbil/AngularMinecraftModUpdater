import { buildPackResult, ResolvedPackEntry } from './cf-pack-results';
import { Interoperability } from '../interop/interoperability';
import { CurseforgeFile, CurseforgeMod } from './types.curseforge';
import {
  ModrinthProject,
  ModrinthVersion,
  ProjectType,
  RequirementLevel
} from '../modrinth/types.modrinth';

const interop = new Interoperability();

const cfMod = {
  id: 7,
  slug: 'x',
  name: 'X',
  summary: 's',
  classId: 6,
  dateCreated: new Date(),
  dateModified: new Date(),
  dateReleased: new Date(),
  categories: [],
  screenshots: [],
  latestFiles: [],
  links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/x' }
} as unknown as CurseforgeMod;

const cfFile = (gameVersions: string[]) =>
  ({
    id: 5000007,
    modId: 7,
    displayName: 'X 1',
    fileName: 'x-1.jar',
    releaseType: 1,
    fileDate: new Date(),
    fileLength: 1,
    downloadCount: 1,
    downloadUrl: null,
    gameVersions,
    hashes: [{ algo: 1, value: 'sha' }],
    fileFingerprint: 1
  }) as unknown as CurseforgeFile;

const entry = (over: Partial<ResolvedPackEntry> = {}): ResolvedPackEntry => ({
  file: cfFile(['Client']),
  mod: cfMod,
  modrinthVersion: null,
  modrinthProject: null,
  download: {
    url: 'https://edge.forgecdn.net/files/5000/007/x-1.jar',
    source: 'curseforge'
  },
  ...over
});

describe('buildPackResult', () => {
  it('ignores the made-up Curseforge defaults and uses the file tags', () => {
    const result = buildPackResult(entry(), interop);
    expect(result.kind).toBe('mod');
    if (result.kind === 'mod') {
      expect(result.environment).toBe('client-side');
      expect(result.version.files[0].url).toContain('forgecdn.net');
      expect(result.version.dependencies).toEqual([]);
    }
  });

  it('uses the Modrinth project when the sha1 matched', () => {
    const project = {
      id: 'P',
      project_type: ProjectType.Mod,
      server_side: RequirementLevel.Required
    } as unknown as ModrinthProject;
    const version = {
      dependencies: [{ project_id: 'D' }],
      files: [
        { hashes: { sha1: 'other' }, url: 'a', primary: true },
        { hashes: { sha1: 'sha' }, url: 'b', primary: false }
      ]
    } as unknown as ModrinthVersion;
    const result = buildPackResult(
      entry({ modrinthProject: project, modrinthVersion: version }),
      interop
    );
    if (result.kind !== 'mod') throw new Error('expected mod');
    expect(result.environment).toBe('client-server');
    expect(result.project).toBe(project);
    expect(result.version.files.length).toBe(1);
    expect(result.version.files[0].hashes.sha1).toBe('sha');
    expect(result.version.dependencies).toEqual([]);
  });

  it('types non-mod classes and keeps them out of the environment groups', () => {
    const result = buildPackResult(
      entry({ mod: { ...cfMod, classId: 6552 } as CurseforgeMod }),
      interop
    );
    if (result.kind !== 'mod') throw new Error('expected mod');
    expect(result.project.project_type).toBe(ProjectType.Shader);
    expect(result.environment).toBe('unknown');
  });

  it('lists files without a download url as manual with the CF page', () => {
    const result = buildPackResult(
      entry({ download: { url: null, source: 'manual' } }),
      interop
    );
    expect(result.kind).toBe('manual');
    expect(result.project.project_url).toBe(
      'https://www.curseforge.com/minecraft/mc-mods/x'
    );
  });
});
