import {
  describeOriginal,
  enrichFromModrinth,
  isUnchanged,
  originalFromCurseforgeFile
} from './original-version';

const shown = (filename: string, id = '1', sha1 = 'x') => ({
  id,
  files: [{ filename, hashes: { sha1 } }]
});

describe('describeOriginal', () => {
  it('shows all parts', () => {
    expect(
      describeOriginal(
        {
          fileName: 'a-1.0.jar',
          mcVersions: ['1.20.1'],
          loaders: ['forge'],
          releaseType: 'beta'
        },
        shown('a-2.0.jar')
      )
    ).toBe('(was: a-1.0.jar · MC 1.20.1 · Forge · beta)');
  });

  it('shows only the file name when nothing else is known', () => {
    expect(describeOriginal({ fileName: 'a.jar' }, shown('b.jar'))).toBe(
      '(was: a.jar)'
    );
  });

  it('hides the release type for releases', () => {
    expect(
      describeOriginal({ fileName: 'a.jar', releaseType: 'release' }, undefined)
    ).toBe('(was: a.jar)');
  });

  it('adds unchanged for the same file name', () => {
    expect(describeOriginal({ fileName: 'a.jar' }, shown('a.jar'))).toBe(
      '(was: a.jar · unchanged)'
    );
  });

  it('is null without an original', () => {
    expect(describeOriginal(undefined, shown('a.jar'))).toBeNull();
  });

  it('shortens many MC versions to a range', () => {
    expect(
      describeOriginal(
        { fileName: 'a.jar', mcVersions: ['1.20.4', '1.20', '1.20.1'] },
        undefined
      )
    ).toBe('(was: a.jar · MC 1.20–1.20.4)');
  });
});

describe('isUnchanged', () => {
  it('matches by CurseForge file id or sha1', () => {
    expect(isUnchanged({ fileName: 'a', cfFileId: 7 }, shown('b', '7'))).toBe(
      true
    );
    expect(
      isUnchanged({ fileName: 'a', sha1: 'h' }, shown('b', '1', 'h'))
    ).toBe(true);
    expect(isUnchanged({ fileName: 'a', cfFileId: 7 }, shown('b', '8'))).toBe(
      false
    );
  });
});

describe('originalFromCurseforgeFile', () => {
  it('reads MC versions, loaders and release type from the game versions', () => {
    const o = originalFromCurseforgeFile({
      id: 5,
      fileName: 'x.jar',
      releaseType: 2,
      gameVersions: ['Forge', '1.20.1', 'Java 17', 'Client'],
      hashes: [{ algo: 1, value: 'abc' }]
    } as any);
    expect(o).toEqual({
      fileName: 'x.jar',
      mcVersions: ['1.20.1'],
      loaders: ['Forge'],
      releaseType: 'beta',
      sha1: 'abc',
      cfFileId: 5
    });
  });
});

describe('enrichFromModrinth', () => {
  it('fills missing parts only', () => {
    const o = enrichFromModrinth({ fileName: 'a.jar', loaders: ['fabric'] }, {
      game_versions: ['1.21.1', 'snap'],
      loaders: ['forge'],
      version_type: 'alpha'
    } as any);
    expect(o).toEqual({
      fileName: 'a.jar',
      mcVersions: ['1.21.1'],
      loaders: ['fabric'],
      releaseType: 'alpha'
    });
  });
});
