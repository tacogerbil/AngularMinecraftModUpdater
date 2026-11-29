import {
  buildAllEdges,
  computeSharedFiles,
  pairKey,
  STRENGTH_RANK
} from './edges';
import {
  OrderEdge,
  OrderedPack,
  OrderResult,
  PackClash,
  ResourcePackInput
} from './types';

/**
 * Computes the priority order (top = highest priority) for dropped resource packs.
 * Pure, deterministic; ties and non-clashing packs preserve `dropIndex`.
 * If `manualOrder` is provided, previously manually-ordered packs keep their
 * relative order and are labelled `"set by you"`.
 */
export function computePackOrder(
  packs: ResourcePackInput[],
  manualOrder?: string[],
  targetPackFormat?: number | null
): OrderResult {
  if (packs.length === 0) return { ordered: [], edges: [] };
  const byId = new Map(packs.map((p) => [p.id, p]));
  const sharedFiles = computeSharedFiles(packs, targetPackFormat);
  const resolvedEdges = resolvePairwiseConflicts(
    buildAllEdges(packs, sharedFiles, targetPackFormat)
  );
  const { accepted, adj, strongCycleIds } = filterCycles(packs, resolvedEdges);
  const computedIds = topoSort(packs, accepted);
  const { finalIds, manualSet } = applyManualOrder(computedIds, manualOrder);
  const ordered = finalIds.map((id) =>
    buildOrderedPack(
      byId.get(id)!,
      byId,
      accepted,
      adj,
      sharedFiles,
      strongCycleIds,
      manualSet
    )
  );
  return { ordered, edges: accepted };
}

/**
 * Keeps the strongest edge(s) per unordered pair.
 * If two opposing edges exist at different strengths, the stronger wins.
 * If two opposing strong edges exist, both are kept so cycle detection flags them.
 */
function resolvePairwiseConflicts(raw: OrderEdge[]): OrderEdge[] {
  const byPair = new Map<string, OrderEdge[]>();
  for (const edge of raw) {
    const key = pairKey(edge.aboveId, edge.belowId);
    const list = byPair.get(key) ?? [];
    list.push(edge);
    byPair.set(key, list);
  }
  const kept: OrderEdge[] = [];
  for (const group of byPair.values()) {
    const maxRank = Math.max(...group.map((e) => STRENGTH_RANK[e.strength]));
    const top = group.filter((e) => STRENGTH_RANK[e.strength] === maxRank);
    const seenDir = new Set<string>();
    for (const e of top) {
      const dir = `${e.aboveId}->${e.belowId}`;
      if (!seenDir.has(dir)) {
        seenDir.add(dir);
        kept.push(e);
      }
    }
  }
  return kept;
}

/**
 * Adds edges from strongest to weakest, dropping any edge that creates a cycle.
 * Cycles among strong edges are recorded in `strongCycleIds` so both packs are
 * flagged `"check this"`.
 */
function filterCycles(
  packs: ResourcePackInput[],
  edges: OrderEdge[]
): {
  accepted: OrderEdge[];
  adj: Map<string, Set<string>>;
  strongCycleIds: Set<string>;
} {
  const dropIdx = new Map(packs.map((p) => [p.id, p.dropIndex]));
  const sorted = [...edges].sort((a, b) => {
    const diff = STRENGTH_RANK[b.strength] - STRENGTH_RANK[a.strength];
    if (diff !== 0) return diff;
    return (dropIdx.get(a.aboveId) ?? 0) - (dropIdx.get(b.aboveId) ?? 0);
  });
  const adj = new Map<string, Set<string>>();
  const accepted: OrderEdge[] = [];
  const strongCycleIds = new Set<string>();
  for (const edge of sorted) {
    const path = findPath(adj, edge.belowId, edge.aboveId);
    if (path) {
      if (isStrong(edge.strength)) {
        path.forEach((id) => strongCycleIds.add(id));
      }
      continue;
    }
    accepted.push(edge);
    const next = adj.get(edge.aboveId) ?? new Set<string>();
    next.add(edge.belowId);
    adj.set(edge.aboveId, next);
  }
  return { accepted, adj, strongCycleIds };
}

/** BFS to find a directed path from `start` to `goal` in `adj`, or null if none. */
function findPath(
  adj: Map<string, Set<string>>,
  start: string,
  goal: string
): string[] | null {
  const queue: string[][] = [[start]];
  const visited = new Set<string>([start]);
  while (queue.length > 0) {
    const path = queue.shift()!;
    const node = path[path.length - 1];
    if (node === goal) return path;
    for (const next of adj.get(node) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([...path, next]);
      }
    }
  }
  return null;
}

/** Kahn's topological sort breaking all ties by `dropIndex` (lowest first). */
function topoSort(packs: ResourcePackInput[], edges: OrderEdge[]): string[] {
  const dropIdx = new Map(packs.map((p) => [p.id, p.dropIndex]));
  const inDegree = new Map<string, number>(packs.map((p) => [p.id, 0]));
  const adj = new Map<string, string[]>(packs.map((p) => [p.id, []]));
  for (const e of edges) {
    adj.get(e.aboveId)!.push(e.belowId);
    inDegree.set(e.belowId, (inDegree.get(e.belowId) ?? 0) + 1);
  }
  const ready = packs
    .filter((p) => inDegree.get(p.id) === 0)
    .map((p) => p.id)
    .sort((a, b) => dropIdx.get(a)! - dropIdx.get(b)!);
  const result: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    result.push(id);
    for (const next of adj.get(id) ?? []) {
      const deg = inDegree.get(next)! - 1;
      inDegree.set(next, deg);
      if (deg === 0) {
        ready.push(next);
        ready.sort((a, b) => dropIdx.get(a)! - dropIdx.get(b)!);
      }
    }
  }
  return result;
}

/**
 * Preserves the relative order of packs that were manually ordered, while
 * letting newly dropped packs sit at their computed positions around them.
 */
function applyManualOrder(
  computedIds: string[],
  manualOrder?: string[]
): { finalIds: string[]; manualSet: Set<string> } {
  if (!manualOrder || manualOrder.length === 0) {
    return { finalIds: computedIds, manualSet: new Set() };
  }
  const present = new Set(computedIds);
  const keptManual = manualOrder.filter((id) => present.has(id));
  const manualSet = new Set(keptManual);
  let manualIdx = 0;
  const finalIds = computedIds.map((id) =>
    manualSet.has(id) ? keptManual[manualIdx++] : id
  );
  return { finalIds, manualSet };
}

function buildOrderedPack(
  pack: ResourcePackInput,
  byId: Map<string, ResourcePackInput>,
  accepted: OrderEdge[],
  adj: Map<string, Set<string>>,
  sharedFiles: Map<string, string[]>,
  strongCycleIds: Set<string>,
  manualSet: Set<string>
): OrderedPack {
  const manual = manualSet.has(pack.id);
  const clashes = clashesFor(pack.id, byId, adj, sharedFiles, strongCycleIds);
  const hasUndecided = clashes.some((c) => c.undecided);
  const inStrongCycle = strongCycleIds.has(pack.id);
  const outgoing = accepted.filter((e) => e.aboveId === pack.id);
  const incoming = accepted.filter((e) => e.belowId === pack.id);
  const orderMatters =
    clashes.length > 0 || outgoing.length > 0 || incoming.length > 0;
  const checkThis = !manual && (inStrongCycle || hasUndecided);
  const reason = reasonFor(
    manual,
    inStrongCycle,
    hasUndecided,
    orderMatters,
    outgoing,
    incoming,
    byId
  );
  return { id: pack.id, reason, manual, checkThis, orderMatters, clashes };
}

function clashesFor(
  packId: string,
  byId: Map<string, ResourcePackInput>,
  adj: Map<string, Set<string>>,
  sharedFiles: Map<string, string[]>,
  strongCycleIds: Set<string>
): PackClash[] {
  const clashes: PackClash[] = [];
  for (const [otherId, other] of byId) {
    if (otherId === packId) continue;
    const key = pairKey(packId, otherId);
    const paths = sharedFiles.get(key);
    if (!paths || paths.length === 0) continue;
    const decided =
      findPath(adj, packId, otherId) !== null ||
      findPath(adj, otherId, packId) !== null;
    const undecided =
      !decided || (strongCycleIds.has(packId) && strongCycleIds.has(otherId));
    clashes.push({ otherId, otherName: other.displayName, paths, undecided });
  }
  return clashes;
}

function reasonFor(
  manual: boolean,
  inStrongCycle: boolean,
  hasUndecided: boolean,
  orderMatters: boolean,
  outgoing: OrderEdge[],
  incoming: OrderEdge[],
  byId: Map<string, ResourcePackInput>
): string {
  if (manual) return 'set by you';
  if (inStrongCycle) return 'conflicting rules — check this';
  if (!orderMatters) return "order doesn't matter";
  if (outgoing.length > 0) {
    const best = [...outgoing].sort(
      (a, b) => STRENGTH_RANK[b.strength] - STRENGTH_RANK[a.strength]
    )[0];
    return best.reason;
  }
  if (hasUndecided) return 'shares files — check this';
  const topNames = incoming
    .slice(0, 2)
    .map((e) => byId.get(e.aboveId)?.displayName ?? e.aboveId)
    .join(', ');
  return `base pack below ${topNames}`;
}

function isStrong(strength: OrderEdge['strength']): boolean {
  return strength === 'strong-dep' || strength === 'strong-text';
}
