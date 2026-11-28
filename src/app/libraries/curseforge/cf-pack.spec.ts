import {
  notFoundMessage,
  chooseDownload,
  forgecdnUrl,
  isCurseforgeManifest,
  parseCurseforgeManifest,
  projectTypeFromClassId,
  sha1OfCurseforgeFile
} from './cf-pack';
import { CurseforgeFile } from './types.curseforge';
import { ProjectType } from '../modrinth/types.modrinth';

const manifest = {
  manifestType: 'minecraftModpack',
  name: 'COBBLEVERSE',
  version: '1.8.0-CF',
  minecraft: { version: '1.21.1' },
  files: [
    { projectID: 1, fileID: 10, required: true },
    { projectID: 2, fileID: 20, required: false },
    { projectID: 'x', fileID: 30 }
  ]
};

const cfFile = (overrides: Partial<CurseforgeFile> = {}) =>
  ({
    id: 8845882,
    fileName: 'Carved Wood-fabric-1.21.1-1.9.8-B.jar',
    downloadUrl: null,
    hashes: [{ algo: 1, value: 'abc' }],
    ...overrides
  }) as unknown as CurseforgeFile;

describe('isCurseforgeManifest', () => {
  it('detects by manifestType, not file name', () => {
    expect(isCurseforgeManifest(manifest)).toBeTrue();
    expect(isCurseforgeManifest({ formatVersion: 1, files: [] })).toBeFalse();
    expect(isCurseforgeManifest(null)).toBeFalse();
  });
});

describe('parseCurseforgeManifest', () => {
  it('reads name, version, minecraft version and valid files', () => {
    const parsed = parseCurseforgeManifest(manifest);
    expect(parsed.name).toBe('COBBLEVERSE');
    expect(parsed.minecraftVersion).toBe('1.21.1');
    expect(parsed.files).toEqual([
      { projectID: 1, fileID: 10, required: true },
      { projectID: 2, fileID: 20, required: false }
    ]);
  });

  it('throws on a non CurseForge manifest', () => {
    expect(() => parseCurseforgeManifest({ files: [] })).toThrow();
  });
});

describe('projectTypeFromClassId', () => {
  it('maps the known class ids', () => {
    expect(projectTypeFromClassId(6)).toBe(ProjectType.Mod);
    expect(projectTypeFromClassId(12)).toBe(ProjectType.ResourcePack);
    expect(projectTypeFromClassId(6552)).toBe(ProjectType.Shader);
  });
});

describe('forgecdnUrl', () => {
  it('builds the CDN path with zero padded remainder', () => {
    expect(forgecdnUrl(8845882, 'Carved Wood-fabric-1.21.1-1.9.8-B.jar')).toBe(
      'https://mediafilez.forgecdn.net/files/8845/882/Carved%20Wood-fabric-1.21.1-1.9.8-B.jar'
    );
    expect(forgecdnUrl(5000007, 'a+b.jar')).toBe(
      'https://mediafilez.forgecdn.net/files/5000/007/a%2Bb.jar'
    );
  });
});

describe('sha1OfCurseforgeFile', () => {
  it('returns the sha1 entry only', () => {
    expect(sha1OfCurseforgeFile(cfFile())).toBe('abc');
    expect(
      sha1OfCurseforgeFile(cfFile({ hashes: [{ algo: 2, value: 'm' }] }))
    ).toBeNull();
  });
});

describe('chooseDownload', () => {
  it('prefers the API download url', () => {
    expect(
      chooseDownload(
        cfFile({ downloadUrl: 'https://x/y.jar' }),
        'https://m/y.jar'
      )
    ).toEqual({
      url: 'https://x/y.jar',
      source: 'curseforge'
    });
  });

  it('then the Modrinth file', () => {
    expect(chooseDownload(cfFile(), 'https://m/y.jar')).toEqual({
      url: 'https://m/y.jar',
      source: 'modrinth'
    });
  });

  it('then the built CDN url', () => {
    const choice = chooseDownload(cfFile(), null);
    expect(choice.source).toBe('forgecdn');
    expect(choice.url).toContain('/files/8845/882/');
  });

  it('falls back to manual when the CDN is blocked', () => {
    expect(chooseDownload(cfFile(), null, false)).toEqual({
      url: null,
      source: 'manual'
    });
  });
});

describe('notFoundMessage', () => {
  it('names only Modrinth when CurseForge was not asked', () => {
    expect(notFoundMessage(false)).toBe('Mod/Hash not found on Modrinth');
  });

  it('names both when CurseForge was asked too', () => {
    expect(notFoundMessage(true)).toBe(
      'Mod/Hash not found on Modrinth or Curseforge'
    );
  });
});
