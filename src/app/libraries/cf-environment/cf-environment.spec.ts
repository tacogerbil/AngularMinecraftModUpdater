import {
  CF_ENV_CACHE_TTL_MS,
  isCurseforgeProjectUrl,
  needsEnvironmentScrape,
  parseCacheEntry,
  parseCfEnvironment
} from './cf-environment';
import { ProjectType } from '../modrinth/types.modrinth';

const page = (value: string) =>
  `### Details\n\nEnvironment\n\n${value}\n\n* * *\n\n### Game Versions\n`;

describe('parseCfEnvironment', () => {
  it('reads Client & Server from a real page snippet', () => {
    expect(parseCfEnvironment(page('Client & Server'))).toBe('client-server');
  });

  it('reads Client as client-side', () => {
    expect(parseCfEnvironment(page('Client'))).toBe('client-side');
  });

  it('reads Server as client-server', () => {
    expect(parseCfEnvironment(page('Server'))).toBe('client-server');
  });

  it('returns null for other values or a missing line', () => {
    expect(parseCfEnvironment(page('Singleplayer'))).toBeNull();
    expect(parseCfEnvironment('Game Versions\n\n1.20.1')).toBeNull();
    expect(parseCfEnvironment('Environment')).toBeNull();
  });

  it('ignores lines that only contain the word', () => {
    expect(parseCfEnvironment('The Environment is nice\n\nClient')).toBeNull();
  });
});

describe('isCurseforgeProjectUrl', () => {
  it('accepts curseforge.com pages only', () => {
    expect(
      isCurseforgeProjectUrl('https://www.curseforge.com/minecraft/mc-mods/x')
    ).toBeTrue();
    expect(isCurseforgeProjectUrl('https://modrinth.com/mod/x')).toBeFalse();
    expect(
      isCurseforgeProjectUrl('https://curseforge.com.evil.io/x')
    ).toBeFalse();
    expect(isCurseforgeProjectUrl('http://www.curseforge.com/x')).toBeFalse();
    expect(isCurseforgeProjectUrl(undefined)).toBeFalse();
    expect(isCurseforgeProjectUrl('not a url')).toBeFalse();
  });
});

describe('parseCacheEntry', () => {
  const entry = JSON.stringify({ environment: 'client-side', savedAt: 1000 });

  it('returns a fresh entry', () => {
    expect(parseCacheEntry(entry, 2000)?.environment).toBe('client-side');
  });

  it('drops expired, malformed and unknown entries', () => {
    expect(parseCacheEntry(entry, 1000 + CF_ENV_CACHE_TTL_MS + 1)).toBeNull();
    expect(parseCacheEntry('{oops', 2000)).toBeNull();
    expect(parseCacheEntry(null, 2000)).toBeNull();
    expect(
      parseCacheEntry(
        JSON.stringify({ environment: 'unknown', savedAt: 1000 }),
        2000
      )
    ).toBeNull();
  });
});

describe('needsEnvironmentScrape', () => {
  const cf = 'https://www.curseforge.com/minecraft/mc-mods/x';
  const make = (
    environment: 'unknown' | 'client-side' | undefined,
    type: ProjectType,
    url: string
  ) => ({ environment, project: { project_type: type, project_url: url } });

  it('is true only for unknown CurseForge mods', () => {
    expect(
      needsEnvironmentScrape(make('unknown', ProjectType.Mod, cf))
    ).toBeTrue();
    expect(
      needsEnvironmentScrape(make(undefined, ProjectType.Mod, cf))
    ).toBeTrue();
    expect(
      needsEnvironmentScrape(make('client-side', ProjectType.Mod, cf))
    ).toBeFalse();
    expect(
      needsEnvironmentScrape(make('unknown', ProjectType.Shader, cf))
    ).toBeFalse();
    expect(
      needsEnvironmentScrape(
        make('unknown', ProjectType.Mod, 'https://modrinth.com/mod/x')
      )
    ).toBeFalse();
  });
});
