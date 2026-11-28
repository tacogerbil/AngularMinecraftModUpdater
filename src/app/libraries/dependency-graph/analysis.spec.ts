import {
  findIncompatiblePairs,
  findLeftovers,
  findMissing,
  findRoots,
  findShared,
  previewRemoval,
  relatedTo,
  summarizeGraph
} from './analysis';
import { buildGraph } from './build-graph';
import { rec } from './graph-fixtures';

const ids = (nodes: { id: string }[]) => nodes.map((n) => n.id);

describe('dependency analysis', () => {
  // a, b -> lib (-> core); b -> opt (optional); orphan is a library nobody uses
  const records = () => [
    rec('a', ['lib']),
    rec('b', ['lib'], ['opt']),
    rec('lib', ['core'], [], { isLibrary: true }),
    rec('core', [], [], { isLibrary: true }),
    rec('opt'),
    rec('orphan', [], [], { isLibrary: true })
  ];

  it('finds the roots: mods nothing requires', () => {
    const g = buildGraph(records());
    expect(ids(findRoots(g))).toEqual(['a', 'b', 'opt', 'orphan']);
  });

  it('never makes a resource pack a root', () => {
    const g = buildGraph([rec('a'), rec('pack', [], [], { isMod: false })]);
    expect(ids(findRoots(g))).toEqual(['a']);
  });

  it('finds leftovers: roots that look like libraries', () => {
    expect(ids(findLeftovers(buildGraph(records())))).toEqual(['orphan']);
  });

  it('finds missing required dependencies', () => {
    const g = buildGraph([rec('a', ['x']), rec('b', ['x', 'y'])]);
    expect(ids(findMissing(g))).toEqual(['x', 'y']);
  });

  it('finds shared mods, most used first', () => {
    const g = buildGraph([
      rec('a', ['l1', 'l2']),
      rec('b', ['l1', 'l2']),
      rec('c', ['l1']),
      rec('l1'),
      rec('l2')
    ]);
    expect(ids(findShared(g))).toEqual(['l1', 'l2']);
    expect(g.nodes.get('l1')!.requiredBy.length).toBe(3);
  });

  it('finds incompatible pairs once, only when both are present', () => {
    const a = rec('a');
    a.deps.push({ target: 'b', type: 'incompatible' });
    const b = rec('b');
    b.deps.push({ target: 'a', type: 'incompatible' });
    const c = rec('c');
    c.deps.push({ target: 'absent', type: 'incompatible' });
    const pairs = findIncompatiblePairs(buildGraph([a, b, c]));
    expect(pairs.length).toBe(1);
  });

  it('survives a required cycle and still gives it a root', () => {
    const g = buildGraph([rec('x', ['y']), rec('y', ['x']), rec('z')]);
    expect(ids(findRoots(g))).toEqual(['x', 'z']);
  });

  it('relates a mod to what it pulls in and what needs it', () => {
    const g = buildGraph(records());
    const lib = relatedTo(g, 'lib');
    expect([...lib.pulls]).toEqual(['core']);
    expect([...lib.needs].sort()).toEqual(['a', 'b']);
  });

  it('does not loop when relating mods in a cycle', () => {
    const g = buildGraph([rec('x', ['y']), rec('y', ['x'])]);
    expect([...relatedTo(g, 'x').pulls]).toEqual(['y']);
  });

  it('previews removal: libs nobody else needs become leftovers', () => {
    const g = buildGraph(records());
    expect(ids(previewRemoval(g, new Set()))).toEqual([]);
    expect(ids(previewRemoval(g, new Set(['a'])))).toEqual([]);
    expect(ids(previewRemoval(g, new Set(['a', 'b'])))).toEqual([
      'core',
      'lib'
    ]);
  });

  it('keeps a lib needed by a remaining root, but not through optional links', () => {
    const g = buildGraph([
      rec('a', ['lib']),
      rec('b', [], ['lib']),
      rec('lib')
    ]);
    // lib is a root only if nobody requires it: a requires it, so removing a leaves it unused
    expect(ids(previewRemoval(g, new Set(['a'])))).toEqual(['lib']);
  });

  it('does not report optional resource packs as leftovers', () => {
    const g = buildGraph([
      rec('a', [], ['pack']),
      rec('pack', [], [], { isMod: false })
    ]);
    expect(ids(previewRemoval(g, new Set()))).toEqual([]);
    expect(ids(previewRemoval(g, new Set(['a'])))).toEqual([]);
  });

  it('summarizes counts', () => {
    const s = summarizeGraph(buildGraph(records()));
    expect(s).toEqual({
      roots: 4,
      leftovers: 1,
      missing: 0,
      shared: 1,
      incompatible: 0,
      withDependencies: 3,
      requiredEdges: 3
    });
  });
});
