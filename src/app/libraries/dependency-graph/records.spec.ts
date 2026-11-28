import {
  curseforgeRecord,
  isCurseforgeLibrary,
  isOnlyCategory,
  modrinthRecord
} from './records';

describe('records', () => {
  it('maps Modrinth dependencies and ignores embedded ones', () => {
    const record = modrinthRecord(
      {
        name: 'v1',
        project_id: 'P',
        dependencies: [
          {
            project_id: 'A',
            version_id: null,
            file_name: null,
            dependency_type: 'required'
          },
          {
            project_id: 'B',
            version_id: null,
            file_name: null,
            dependency_type: 'optional'
          },
          {
            project_id: 'C',
            version_id: null,
            file_name: null,
            dependency_type: 'incompatible'
          },
          {
            project_id: 'D',
            version_id: null,
            file_name: null,
            dependency_type: 'embedded'
          },
          {
            project_id: null,
            version_id: 'v',
            file_name: null,
            dependency_type: 'required'
          }
        ]
      } as any,
      { title: 'Proj', categories: ['library'], project_type: 'mod' } as any
    );
    expect(record.id).toBe('mr:P');
    expect(record.name).toBe('Proj');
    expect(record.isLibrary).toBeTrue();
    expect(record.deps).toEqual([
      { target: 'mr:A', type: 'required' },
      { target: 'mr:B', type: 'optional' },
      { target: 'mr:C', type: 'incompatible' }
    ]);
  });

  it('maps CurseForge relation types 3, 2, 5 and skips 1, 4, 6', () => {
    const record = curseforgeRecord(
      {
        modId: 7,
        displayName: 'file',
        dependencies: [1, 2, 3, 4, 5, 6].map((relationType) => ({
          modId: 100 + relationType,
          relationType
        }))
      } as any,
      {
        name: 'Mod',
        classId: 6,
        categories: [{ name: 'API and Library' }],
        links: { websiteUrl: 'https://cf/m' }
      } as any
    );
    expect(record.deps).toEqual([
      { target: 'cf:102', type: 'optional' },
      { target: 'cf:103', type: 'required' },
      { target: 'cf:105', type: 'incompatible' }
    ]);
    expect(record.isLibrary).toBeTrue();
    expect(record.url).toBe('https://cf/m');
  });

  it('uses the Modrinth id as node id and keeps the CurseForge id as alias', () => {
    const record = curseforgeRecord(
      { modId: 7, displayName: 'f', dependencies: [] } as any,
      null,
      'mr:P'
    );
    expect(record.id).toBe('mr:P');
    expect(record.aliases).toEqual(['cf:7']);
  });

  it('treats non-mod CurseForge classes as not mods', () => {
    const pack = curseforgeRecord(
      { modId: 1, displayName: 'f', dependencies: [] } as any,
      { name: 'RP', classId: 12, categories: [] } as any
    );
    expect(pack.isMod).toBeFalse();
    expect(isCurseforgeLibrary(null)).toBeFalse();
  });

  it('counts only pure libraries as libraries', () => {
    expect(isOnlyCategory(['library'], 'library')).toBeTrue();
    expect(isOnlyCategory(['decoration', 'library'], 'library')).toBeFalse();
    expect(isOnlyCategory([], 'library')).toBeFalse();
    const continuity = {
      categories: [{ name: 'API and Library' }, { name: 'Cosmetic' }]
    } as any;
    expect(isCurseforgeLibrary(continuity)).toBeFalse();
    expect(
      isCurseforgeLibrary({ categories: [{ name: 'API and Library' }] } as any)
    ).toBeTrue();
  });

  it('lets Modrinth categories decide the library check for CF files', () => {
    const file = { modId: 1, displayName: 'f', dependencies: [] } as any;
    const cfPureLib = {
      name: 'RPO',
      categories: [{ name: 'API and Library' }]
    } as any;
    const mrLibAndUtility = { categories: ['library', 'utility'] } as any;
    expect(curseforgeRecord(file, cfPureLib).isLibrary).toBeTrue();
    expect(
      curseforgeRecord(file, cfPureLib, undefined, mrLibAndUtility).isLibrary
    ).toBeFalse();
  });
});
