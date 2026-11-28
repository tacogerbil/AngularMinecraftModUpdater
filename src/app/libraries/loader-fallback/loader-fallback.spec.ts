import {
  collectDependencyIds,
  connectorReplacement,
  FORGIFIED_FABRIC_API_ID,
  dependencyNote,
  describeOtherLoader,
  fallbackLoaders,
  loaderDisplayName,
  pickFallbackBuilds
} from './loader-fallback';

interface Build {
  id: string;
  loaders: string[];
  mc: string[];
}
const pick = (selected: string, builds: Build[], mc = '1.21.1') =>
  pickFallbackBuilds(
    selected,
    mc,
    builds,
    (b) => b.loaders,
    (b) => b.mc
  );

describe('loader fallback', () => {
  it('orders fallbacks by selected loader', () => {
    expect(fallbackLoaders('NeoForge')).toEqual(['fabric', 'quilt']);
    expect(fallbackLoaders('Forge')).toEqual(['fabric', 'quilt']);
    expect(fallbackLoaders('Fabric')).toEqual(['neoforge', 'forge']);
    expect(fallbackLoaders('Quilt')).toEqual(['neoforge', 'forge']);
    expect(fallbackLoaders('other')).toEqual([]);
  });

  it('prefers Fabric over Quilt for NeoForge', () => {
    const result = pick('NeoForge', [
      { id: 'q', loaders: ['quilt'], mc: ['1.21.1'] },
      { id: 'f', loaders: ['fabric'], mc: ['1.21.1'] }
    ]);
    expect(result?.loader).toBe('fabric');
    expect(result?.items.map((b) => b.id)).toEqual(['f']);
  });

  it('falls to Quilt when Fabric has nothing for the version', () => {
    const result = pick('NeoForge', [
      { id: 'f', loaders: ['fabric'], mc: ['1.20.1'] },
      { id: 'q', loaders: ['quilt'], mc: ['1.21.1'] }
    ]);
    expect(result?.loader).toBe('quilt');
  });

  it('prefers NeoForge over Forge for Fabric, then Forge', () => {
    const both = pick('Fabric', [
      { id: 'a', loaders: ['forge'], mc: ['1.21.1'] },
      { id: 'b', loaders: ['neoforge'], mc: ['1.21.1'] }
    ]);
    expect(both?.loader).toBe('neoforge');
    const onlyForge = pick('Quilt', [
      { id: 'a', loaders: ['forge'], mc: ['1.21.1'] }
    ]);
    expect(onlyForge?.loader).toBe('forge');
  });

  it('matches the MC version exactly', () => {
    const result = pick('NeoForge', [
      { id: 'x', loaders: ['fabric'], mc: ['1.21.10', '1.21.11'] }
    ]);
    expect(result).toBeNull();
  });

  it('keeps only the picked loader, newest first as given', () => {
    const result = pick('NeoForge', [
      { id: '1', loaders: ['fabric'], mc: ['1.21.1'] },
      { id: '2', loaders: ['quilt'], mc: ['1.21.1'] },
      { id: '3', loaders: ['fabric', 'quilt'], mc: ['1.21.1', '1.21'] }
    ]);
    expect(result?.items.map((b) => b.id)).toEqual(['1', '3']);
  });

  it('returns null when nothing is found', () => {
    expect(pick('NeoForge', [])).toBeNull();
    expect(
      pick('NeoForge', [{ id: 'n', loaders: ['neoforge'], mc: ['1.21.1'] }])
    ).toBeNull();
  });

  it('formats the card label', () => {
    expect(loaderDisplayName('neoforge')).toBe('NeoForge');
    expect(describeOtherLoader('fabric', '1.21.1', 'NeoForge')).toBe(
      'Fabric build for 1.21.1 — you selected NeoForge'
    );
  });

  it('collects required dependencies per loader, once, minus excluded', () => {
    const dep = (id: string | null, type = 'required') => ({
      project_id: id,
      dependency_type: type
    });
    const result = collectDependencyIds(
      [
        { loader: 'fabric', dependencies: [dep('a'), dep('b'), dep('x')] },
        {
          loader: 'quilt',
          dependencies: [dep('a'), dep('c'), dep('o', 'optional'), dep(null)]
        }
      ],
      new Set(['x'])
    );
    expect(result.get('fabric')).toEqual(['a', 'b']);
    expect(result.get('quilt')).toEqual(['c']);
  });

  it('adds the Connector note only to Fabric API', () => {
    expect(dependencyNote('P7dR8mSH')).toContain('Forgified Fabric API');
    expect(dependencyNote('306612')).toContain('Forgified Fabric API');
    expect(dependencyNote('other')).toBeNull();
  });

  it('replaces Fabric API with Forgified Fabric API on NeoForge/Forge only', () => {
    expect(connectorReplacement('P7dR8mSH', 'NeoForge')).toBe(
      FORGIFIED_FABRIC_API_ID
    );
    expect(connectorReplacement('306612', 'Forge')).toBe(
      FORGIFIED_FABRIC_API_ID
    );
    expect(connectorReplacement('P7dR8mSH', 'Fabric')).toBeNull();
    expect(connectorReplacement('other', 'NeoForge')).toBeNull();
  });
});
