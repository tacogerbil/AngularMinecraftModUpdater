import { DepEdge, DepGraph, DepNode, ModRecord, Placeholder } from './types';

/**
 * Builds the dependency graph from the mods the user loaded.
 *
 * Records that name the same mod (same id, or one lists the other's id as an
 * alias) become one node and their links are merged. Links to a mod outside
 * the set are kept only if required: they become placeholder nodes
 * (`inSet: false`). Optional and incompatible links to absent mods are
 * dropped, since the user did not download those mods.
 *
 * @param records The mods of the set.
 * @param placeholders Names for missing mods, by node id (optional).
 */
export function buildGraph(
  records: ModRecord[],
  placeholders: Record<string, Placeholder> = {}
): DepGraph {
  const canonical = canonicalIds(records);
  const nodes = new Map<string, DepNode>();
  for (const record of records) {
    mergeRecord(nodes, record, canonical);
  }
  addPlaceholders(nodes, placeholders);
  linkBackwards(nodes);
  return { nodes };
}

/** Maps every id and alias to the id of its node. */
function canonicalIds(records: ModRecord[]): (id: string) => string {
  const aliasOf = new Map<string, string>();
  for (const record of records) {
    for (const alias of record.aliases) aliasOf.set(alias, record.id);
  }
  return (id) => aliasOf.get(id) ?? id;
}

function mergeRecord(
  nodes: Map<string, DepNode>,
  record: ModRecord,
  canonical: (id: string) => string
): void {
  const id = canonical(record.id);
  const edges = record.deps
    .map((dep) => ({ target: canonical(dep.target), type: dep.type }))
    .filter((dep) => dep.target !== id);
  const node = nodes.get(id);
  if (!node) {
    nodes.set(id, {
      id,
      name: record.name,
      url: record.url,
      inSet: true,
      isLibrary: record.isLibrary,
      isMod: record.isMod,
      deps: uniqueEdges(edges),
      requiredBy: [],
      optionalBy: [],
      incompatibleWith: []
    });
    return;
  }
  node.isLibrary = node.isLibrary || record.isLibrary;
  node.isMod = node.isMod || record.isMod;
  node.url = node.url ?? record.url;
  node.deps = uniqueEdges([...node.deps, ...edges]);
}

function uniqueEdges(edges: DepEdge[]): DepEdge[] {
  const seen = new Set<string>();
  return edges.filter((edge) => {
    const key = `${edge.type}:${edge.target}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Drops links to absent mods unless required; adds nodes for those. */
function addPlaceholders(
  nodes: Map<string, DepNode>,
  placeholders: Record<string, Placeholder>
): void {
  for (const node of [...nodes.values()]) {
    node.deps = node.deps.filter((edge) => {
      if (nodes.has(edge.target)) return true;
      if (edge.type !== 'required') return false;
      const info = placeholders[edge.target];
      nodes.set(edge.target, {
        id: edge.target,
        name: info?.name ?? edge.target,
        url: info?.url ?? null,
        inSet: false,
        isLibrary: false,
        isMod: true,
        deps: [],
        requiredBy: [],
        optionalBy: [],
        incompatibleWith: []
      });
      return true;
    });
  }
}

function linkBackwards(nodes: Map<string, DepNode>): void {
  for (const node of nodes.values()) {
    for (const edge of node.deps) {
      const target = nodes.get(edge.target)!;
      if (edge.type === 'required') target.requiredBy.push(node.id);
      else if (edge.type === 'optional') target.optionalBy.push(node.id);
      else target.incompatibleWith.push(node.id);
    }
  }
}
