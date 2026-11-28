import { DepGraph, DepNode, EdgeType } from './types';

/** One visible line of the collapsible tree. */
export interface TreeRow {
  /** Path from the root, unique per line (a shared mod repeats per parent). */
  key: string;
  nodeId: string;
  depth: number;
  /** How the parent relates to this mod; `root` for the top level. */
  edge: EdgeType | 'root';
  expandable: boolean;
  expanded: boolean;
  /** This mod is already an ancestor on the path: not expanded again. */
  cycle: boolean;
  usedBy: number;
}

export interface TreeOptions {
  /** Row keys the user opened. */
  expanded: Set<string>;
  /** Name filter; paths to matches are opened automatically. */
  search: string;
}

const EDGE_ORDER: Record<EdgeType, number> = {
  required: 0,
  optional: 1,
  incompatible: 2
};

/** Mods whose name matches, plus everything that leads to them. */
export function searchScope(
  graph: DepGraph,
  search: string
): Set<string> | null {
  const text = search.trim().toLowerCase();
  if (!text) return null;
  const scope = new Set<string>();
  const stack: string[] = [];
  for (const node of graph.nodes.values()) {
    if (node.name.toLowerCase().includes(text)) {
      scope.add(node.id);
      stack.push(node.id);
    }
  }
  while (stack.length) {
    const node = graph.nodes.get(stack.pop()!)!;
    for (const parent of [...node.requiredBy, ...node.optionalBy]) {
      if (!scope.has(parent)) {
        scope.add(parent);
        stack.push(parent);
      }
    }
  }
  return scope;
}

/**
 * Turns the graph into the visible rows. Only opened rows show their
 * children; a mod already on the path is marked as a cycle, not expanded.
 */
export function flattenTree(
  graph: DepGraph,
  rootIds: string[],
  options: TreeOptions
): TreeRow[] {
  const scope = searchScope(graph, options.search);
  const rows: TreeRow[] = [];
  const visit = (
    id: string,
    parentKey: string,
    depth: number,
    edge: TreeRow['edge'],
    path: Set<string>
  ) => {
    const node = graph.nodes.get(id)!;
    const key = parentKey ? `${parentKey}>${id}` : id;
    const cycle = path.has(id);
    const children = cycle ? [] : childrenOf(graph, node, scope);
    const expandable = children.length > 0 && edge !== 'incompatible';
    const expanded =
      expandable && (options.expanded.has(key) || scope !== null);
    rows.push({
      key,
      nodeId: id,
      depth,
      edge,
      expandable,
      expanded,
      cycle,
      usedBy: node.requiredBy.length
    });
    if (!expanded) return;
    const nextPath = new Set(path).add(id);
    for (const child of children) {
      visit(child.target, key, depth + 1, child.type, nextPath);
    }
  };
  for (const id of rootIds) {
    if (!scope || scope.has(id)) visit(id, '', 0, 'root', new Set());
  }
  return rows;
}

/** Links shown under a mod: required, then optional, then incompatible. */
function childrenOf(
  graph: DepGraph,
  node: DepNode,
  scope: Set<string> | null
): { target: string; type: EdgeType }[] {
  return node.deps
    .filter((edge) => !scope || scope.has(edge.target))
    .sort(
      (a, b) =>
        EDGE_ORDER[a.type] - EDGE_ORDER[b.type] ||
        graph.nodes
          .get(a.target)!
          .name.localeCompare(graph.nodes.get(b.target)!.name)
    );
}
