import { filterIndexesByLoader, filterIndexesByVersion } from './cf-indexes';
import { ModFileIndex, ModLoaderType } from './types.curseforge';

const index = (
  fileId: number,
  gameVersion: string,
  modLoader: ModLoaderType
): ModFileIndex => ({
  fileId,
  gameVersion,
  modLoader,
  filename: `f${fileId}.jar`,
  releaseType: 1,
  gameVersionTypeId: 1
});

describe('cf-indexes', () => {
  const indexes = [
    index(1, '1.21.1', ModLoaderType.Fabric),
    index(2, '1.21.1', ModLoaderType.Forge),
    index(3, '1.20.1', ModLoaderType.Fabric),
    index(4, '1.21.10', ModLoaderType.Fabric)
  ];

  it('filters by loader predicate', () => {
    const out = filterIndexesByLoader(
      indexes,
      (l) => l === ModLoaderType.Fabric
    );
    expect(out.map((i) => i.fileId)).toEqual([1, 3, 4]);
  });

  it('filters by Minecraft version', () => {
    expect(
      filterIndexesByVersion(indexes, '1.21.1').map((i) => i.fileId)
    ).toEqual([1, 2]);
  });

  it('does not match 1.21.10 for 1.21.1', () => {
    expect(
      filterIndexesByVersion(indexes, '1.21.1').some((i) => i.fileId === 4)
    ).toBeFalse();
  });

  it('loader and version filters combine', () => {
    const out = filterIndexesByVersion(
      filterIndexesByLoader(indexes, (l) => l === ModLoaderType.Fabric),
      '1.21.1'
    );
    expect(out.map((i) => i.fileId)).toEqual([1]);
  });
});
