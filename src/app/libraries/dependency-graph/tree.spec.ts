import { buildGraph } from './build-graph';
import { rec } from './graph-fixtures';
import { flattenTree, searchScope } from './tree';

const open = (...keys: string[]) => ({
  expanded: new Set(keys),
  search: ''
});

describe('flattenTree', () => {
  const graph = () =>
    buildGraph([
      rec('a', ['lib']),
      rec('b', ['lib'], ['opt']),
      rec('lib'),
      rec('opt')
    ]);

  it('shows only the roots when nothing is opened', () => {
    const rows = flattenTree(graph(), ['a', 'b', 'opt'], open());
    expect(rows.map((r) => r.nodeId)).toEqual(['a', 'b', 'opt']);
    expect(rows[0].expandable).toBeTrue();
    expect(rows[2].expandable).toBeFalse();
  });

  it('lists a shared library under every opened parent with its count', () => {
    const rows = flattenTree(graph(), ['a', 'b'], open('a', 'b'));
    const libs = rows.filter((r) => r.nodeId === 'lib');
    expect(libs.length).toBe(2);
    expect(libs[0].usedBy).toBe(2);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it('puts required before optional and marks the edge type', () => {
    const rows = flattenTree(graph(), ['b'], open('b'));
    expect(rows.map((r) => [r.nodeId, r.edge])).toEqual([
      ['b', 'root'],
      ['lib', 'required'],
      ['opt', 'optional']
    ]);
  });

  it('stops at a cycle instead of looping', () => {
    const g = buildGraph([rec('x', ['y']), rec('y', ['x'])]);
    const rows = flattenTree(g, ['x'], open('x', 'x>y', 'x>y>x'));
    expect(rows.map((r) => r.nodeId)).toEqual(['x', 'y', 'x']);
    expect(rows[2].cycle).toBeTrue();
    expect(rows[2].expandable).toBeFalse();
  });

  it('does not expand incompatible rows', () => {
    const a = rec('a');
    a.deps.push({ target: 'b', type: 'incompatible' });
    const g = buildGraph([a, rec('b', ['c']), rec('c')]);
    const rows = flattenTree(g, ['a'], open('a', 'a>b'));
    expect(rows.map((r) => r.nodeId)).toEqual(['a', 'b']);
    expect(rows[1].expandable).toBeFalse();
  });

  it('filters by name and opens the path to the match', () => {
    const g = buildGraph([
      rec('a', ['lib'], [], { name: 'Alpha' }),
      rec('b', [], [], { name: 'Beta' }),
      rec('lib', [], [], { name: 'Special Lib' })
    ]);
    const rows = flattenTree(g, ['a', 'b'], {
      expanded: new Set(),
      search: 'special'
    });
    expect(rows.map((r) => r.nodeId)).toEqual(['a', 'lib']);
    expect(searchScope(g, '')).toBeNull();
  });

  it('copes with a large graph', () => {
    const records = [rec('core')];
    for (let i = 0; i < 150; i++) records.push(rec(`m${i}`, ['core']));
    const g = buildGraph(records);
    const roots = Array.from({ length: 150 }, (_, i) => `m${i}`);
    expect(flattenTree(g, roots, open()).length).toBe(150);
  });
});
