import { DepGraph, DepNode } from './types';

/** Counts shown at the top of the map. */
export interface GraphSummary {
  roots: number;
  leftovers: number;
  missing: number;
  shared: number;
  incompatible: number;
  /** Mods of the set that list at least one dependency. */
  withDependencies: number;
  requiredEdges: number;
}

const byName = (a: DepNode, b: DepNode) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/**
 * The mods nothing else requires: what the user chose. Resource packs and
 * shaders only count when something depends on them, so they are never roots.
 * A group of mods that only require each other (a cycle) gets its first mod
 * by name as root, so nothing in the set stays unreachable.
 */
export function findRoots(graph: DepGraph): DepNode[] {
  const inSet = [...graph.nodes.values()].filter((n) => n.inSet && n.isMod);
  const roots = inSet.filter((n) => n.requiredBy.length === 0).sort(byName);
  const reached = reachableViaRequired(
    graph,
    roots.map((n) => n.id)
  );
  for (const node of [...inSet].sort(byName)) {
    if (reached.has(node.id)) continue;
    roots.push(node);
    for (const id of reachableViaRequired(graph, [node.id])) reached.add(id);
  }
  return roots.sort(byName);
}

/** Roots that look like libraries: probably downloaded only as a dependency. */
export function findLeftovers(graph: DepGraph): DepNode[] {
  return findRoots(graph).filter((n) => n.isLibrary);
}

/** Required dependencies that are not in the set. */
export function findMissing(graph: DepGraph): DepNode[] {
  return [...graph.nodes.values()].filter((n) => !n.inSet).sort(byName);
}

/** Mods of the set that two or more mods require, most used first. */
export function findShared(graph: DepGraph): DepNode[] {
  return [...graph.nodes.values()]
    .filter((n) => n.inSet && n.requiredBy.length >= 2)
    .sort((a, b) => b.requiredBy.length - a.requiredBy.length || byName(a, b));
}

/** Pairs of mods of the set where one lists the other as incompatible. */
export function findIncompatiblePairs(graph: DepGraph): [DepNode, DepNode][] {
  const pairs = new Map<string, [DepNode, DepNode]>();
  for (const node of graph.nodes.values()) {
    for (const edge of node.deps) {
      if (edge.type !== 'incompatible') continue;
      const key = [node.id, edge.target].sort().join('|');
      pairs.set(key, [node, graph.nodes.get(edge.target)!]);
    }
  }
  return [...pairs.values()];
}

/** Everything a mod pulls in, and everything that needs it (not itself). */
export function relatedTo(
  graph: DepGraph,
  id: string
): { pulls: Set<string>; needs: Set<string> } {
  const walk = (next: (n: DepNode) => string[]) => {
    const seen = new Set<string>();
    const stack = [id];
    while (stack.length) {
      const node = graph.nodes.get(stack.pop()!);
      for (const nextId of node ? next(node) : []) {
        if (nextId !== id && !seen.has(nextId)) {
          seen.add(nextId);
          stack.push(nextId);
        }
      }
    }
    return seen;
  };
  return {
    pulls: walk((n) =>
      n.deps.filter((e) => e.type !== 'incompatible').map((e) => e.target)
    ),
    needs: walk((n) => [...n.requiredBy, ...n.optionalBy])
  };
}

/**
 * Which mods become leftovers if the given roots are removed: mods that a
 * removed root pulled in (over required links) and that no remaining root
 * still requires, directly or through other mods. The removed roots
 * themselves are not listed.
 */
export function previewRemoval(
  graph: DepGraph,
  removedRootIds: Set<string>
): DepNode[] {
  const roots = findRoots(graph);
  const before = reachableViaRequired(
    graph,
    roots.map((n) => n.id)
  );
  const after = reachableViaRequired(
    graph,
    roots.filter((n) => !removedRootIds.has(n.id)).map((n) => n.id)
  );
  return [...before]
    .filter((id) => !after.has(id) && !removedRootIds.has(id))
    .map((id) => graph.nodes.get(id)!)
    .filter((n) => n.inSet)
    .sort(byName);
}

export function summarizeGraph(graph: DepGraph): GraphSummary {
  const inSet = [...graph.nodes.values()].filter((n) => n.inSet);
  const requiredEdges = inSet.reduce(
    (sum, n) => sum + n.deps.filter((e) => e.type === 'required').length,
    0
  );
  return {
    roots: findRoots(graph).length,
    leftovers: findLeftovers(graph).length,
    missing: findMissing(graph).length,
    shared: findShared(graph).length,
    incompatible: findIncompatiblePairs(graph).length,
    withDependencies: inSet.filter((n) => n.deps.length > 0).length,
    requiredEdges
  };
}

/** Ids reachable from the starts (included) over required links. */
function reachableViaRequired(graph: DepGraph, starts: string[]): Set<string> {
  const seen = new Set<string>(starts);
  const stack = [...starts];
  while (stack.length) {
    const node = graph.nodes.get(stack.pop()!);
    for (const edge of node?.deps ?? []) {
      if (edge.type === 'required' && !seen.has(edge.target)) {
        seen.add(edge.target);
        stack.push(edge.target);
      }
    }
  }
  return seen;
}
