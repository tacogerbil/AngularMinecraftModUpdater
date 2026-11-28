import { buildGraph } from './build-graph';
import { rec } from './graph-fixtures';

describe('buildGraph', () => {
  it('links nodes both ways', () => {
    const g = buildGraph([rec('a', ['lib']), rec('lib')]);
    expect(g.nodes.get('lib')!.requiredBy).toEqual(['a']);
    expect(g.nodes.get('a')!.deps.map((d) => d.target)).toEqual(['lib']);
  });

  it('adds a placeholder for a required dependency outside the set', () => {
    const g = buildGraph([rec('a', ['gone'])], {
      gone: { name: 'Gone Lib', url: 'https://x' }
    });
    const gone = g.nodes.get('gone')!;
    expect(gone.inSet).toBeFalse();
    expect(gone.name).toBe('Gone Lib');
    expect(gone.url).toBe('https://x');
  });

  it('falls back to the id when a placeholder has no name', () => {
    const g = buildGraph([rec('a', ['cf:5'])]);
    expect(g.nodes.get('cf:5')!.name).toBe('cf:5');
  });

  it('drops optional links to mods that are not in the set', () => {
    const g = buildGraph([rec('a', [], ['absent'])]);
    expect(g.nodes.has('absent')).toBeFalse();
    expect(g.nodes.get('a')!.deps).toEqual([]);
  });

  it('merges records through aliases and unions their links', () => {
    const cf = rec('cf:1', ['cf:2'], [], { aliases: [] });
    const mr = rec('mr:a', [], [], { aliases: ['cf:1'] });
    const lib = rec('cf:2');
    const g = buildGraph([mr, cf, lib]);
    expect(g.nodes.has('cf:1')).toBeFalse();
    expect(g.nodes.get('mr:a')!.deps.map((d) => d.target)).toEqual(['cf:2']);
  });

  it('resolves link targets through aliases', () => {
    const g = buildGraph([
      rec('a', ['cf:9']),
      rec('mr:x', [], [], { aliases: ['cf:9'] })
    ]);
    expect(g.nodes.get('mr:x')!.requiredBy).toEqual(['a']);
    expect(g.nodes.has('cf:9')).toBeFalse();
  });

  it('ignores self links and duplicate links', () => {
    const g = buildGraph([rec('a', ['a', 'b', 'b']), rec('b')]);
    expect(g.nodes.get('a')!.deps.length).toBe(1);
  });
});
