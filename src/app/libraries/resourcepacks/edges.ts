import {
  DEFAULT_PACK_FORMAT,
  declaredOverlayDirs,
  matchingOverlayDirs
} from './pack-format';
import { EdgeStrength, OrderEdge, ResourcePackInput } from './types';

/** Priority rank of each edge strength (higher number = stronger rule). */
export const STRENGTH_RANK: Record<EdgeStrength, number> = {
  'strong-dep': 4,
  'strong-text': 3,
  'medium-name': 2,
  'weak-overlap': 1
};

const IGNORED_OVERLAP_PATHS = new Set(['pack.mcmeta', 'pack.png']);

/**
 * Returns resolved asset file paths for `pack` at `targetPackFormat`:
 * root files (excluding declared overlay dirs) plus files from overlays matching
 * `targetPackFormat` with their overlay directory prefix stripped.
 */
export function assetPathsOf(
  pack: ResourcePackInput,
  targetPackFormat?: number | null
): Set<string> {
  const effectiveFormat =
    targetPackFormat ?? pack.mcmeta?.packFormat ?? DEFAULT_PACK_FORMAT;
  const declaredDirs = declaredOverlayDirs(pack.mcmeta);
  const matchingDirs = matchingOverlayDirs(pack.mcmeta, effectiveFormat);
  const out = new Set<string>();

  for (const raw of pack.files) {
    const path = raw.replace(/^\/+/, '');
    if (!path || path.endsWith('/') || IGNORED_OVERLAP_PATHS.has(path))
      continue;
    if (isInsideAnyDir(path, declaredDirs)) continue;
    out.add(path);
  }
  for (const dir of matchingDirs) {
    const prefix = `${dir}/`;
    for (const raw of pack.files) {
      const path = raw.replace(/^\/+/, '');
      if (!path.startsWith(prefix) || path.endsWith('/')) continue;
      const resolved = path.slice(prefix.length);
      if (resolved && !IGNORED_OVERLAP_PATHS.has(resolved)) out.add(resolved);
    }
  }
  return out;
}

function isInsideAnyDir(path: string, dirs: Set<string>): boolean {
  for (const dir of dirs) {
    if (path.startsWith(`${dir}/`)) return true;
  }
  return false;
}

/** Computes pairwise shared resolved asset file paths keyed by sorted `idA::idB`. */
export function computeSharedFiles(
  packs: ResourcePackInput[],
  targetPackFormat?: number | null
): Map<string, string[]> {
  const sets = new Map<string, Set<string>>();
  for (const p of packs) sets.set(p.id, assetPathsOf(p, targetPackFormat));
  const shared = new Map<string, string[]>();
  for (let i = 0; i < packs.length; i++) {
    for (let j = i + 1; j < packs.length; j++) {
      const a = packs[i];
      const b = packs[j];
      const setA = sets.get(a.id)!;
      const setB = sets.get(b.id)!;
      const common: string[] = [];
      for (const path of setA) {
        if (setB.has(path)) common.push(path);
      }
      if (common.length > 0) {
        common.sort();
        shared.set(pairKey(a.id, b.id), common);
      }
    }
  }
  return shared;
}

/** Deterministic unordered key for a pair of pack IDs. */
export function pairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
}

/** Builds all raw ordering edges from dependency, description, name, and overlap rules. */
export function buildAllEdges(
  packs: ResourcePackInput[],
  sharedFiles: Map<string, string[]>,
  targetPackFormat?: number | null
): OrderEdge[] {
  const edges: OrderEdge[] = [
    ...buildDependencyEdges(packs),
    ...buildDescriptionEdges(packs),
    ...buildNameEdges(packs)
  ];
  const coveredPairs = new Set(edges.map((e) => pairKey(e.aboveId, e.belowId)));
  edges.push(
    ...buildOverlapEdges(packs, sharedFiles, coveredPairs, targetPackFormat)
  );
  return edges;
}

/** Rule 1 (Strong): A's Modrinth version or CF file lists B's project as required -> A above B. */
function buildDependencyEdges(packs: ResourcePackInput[]): OrderEdge[] {
  const byProject = new Map<string, ResourcePackInput[]>();
  for (const p of packs) {
    if (!p.meta.projectId) continue;
    const list = byProject.get(p.meta.projectId) ?? [];
    list.push(p);
    byProject.set(p.meta.projectId, list);
  }
  const edges: OrderEdge[] = [];
  for (const a of packs) {
    for (const depId of a.meta.requiredProjectIds) {
      for (const b of byProject.get(depId) ?? []) {
        if (a.id === b.id) continue;
        edges.push({
          aboveId: a.id,
          belowId: b.id,
          strength: 'strong-dep',
          reason: `above ${b.displayName}: required dependency`
        });
      }
    }
  }
  return edges;
}

/** Rule 2 (Strong): A's description text says above/below/requires/made for B. */
function buildDescriptionEdges(packs: ResourcePackInput[]): OrderEdge[] {
  const edges: OrderEdge[] = [];
  for (const a of packs) {
    const text = normalizeText(a.meta.descriptionText);
    if (!text) continue;
    for (const b of packs) {
      if (a.id === b.id) continue;
      const edge = matchDescriptionRelation(a, b, text);
      if (edge) edges.push(edge);
    }
  }
  return edges;
}

/** Checks if `a`'s normalized description text expresses an ordering relation with `b`. */
function matchDescriptionRelation(
  a: ResourcePackInput,
  b: ResourcePackInput,
  text: string
): OrderEdge | null {
  const targets = matchTargetsFor(b);
  for (const target of targets) {
    const escaped = escapeRegex(target);
    if (new RegExp(`\\babove\\s+(?:the\\s+)?${escaped}\\b`, 'i').test(text)) {
      return {
        aboveId: a.id,
        belowId: b.id,
        strength: 'strong-text',
        reason: `above ${b.displayName}: description says load above`
      };
    }
    if (new RegExp(`\\bbelow\\s+(?:the\\s+)?${escaped}\\b`, 'i').test(text)) {
      return {
        aboveId: b.id,
        belowId: a.id,
        strength: 'strong-text',
        reason: `above ${a.displayName}: ${a.displayName} description says load below`
      };
    }
    if (
      new RegExp(
        `\\b(?:requires?|made\\s+for)\\s+(?:the\\s+)?${escaped}\\b`,
        'i'
      ).test(text)
    ) {
      return {
        aboveId: a.id,
        belowId: b.id,
        strength: 'strong-text',
        reason: `above ${b.displayName}: description says requires/made for`
      };
    }
  }
  return null;
}

/** Rule 3 (Medium): A's name contains B's full name -> A above B. */
function buildNameEdges(packs: ResourcePackInput[]): OrderEdge[] {
  const edges: OrderEdge[] = [];
  for (const a of packs) {
    const nameA = normalizeText(a.displayName);
    for (const b of packs) {
      if (a.id === b.id) continue;
      const nameB = normalizeText(b.displayName);
      if (nameB.length < 3 || nameA.length <= nameB.length) continue;
      const re = new RegExp(`\\b${escapeRegex(nameB)}\\b`, 'i');
      if (re.test(nameA)) {
        edges.push({
          aboveId: a.id,
          belowId: b.id,
          strength: 'medium-name',
          reason: `above ${b.displayName}: name contains "${b.displayName}"`
        });
      }
    }
  }
  return edges;
}

/**
 * Rule 4 (Weak): for clashing packs with no stronger edge, local packs go above
 * catalog packs; otherwise the smaller tweak pack (fewer total asset files)
 * goes above the bigger pack. Equal sizes stay undecided.
 */
function buildOverlapEdges(
  packs: ResourcePackInput[],
  sharedFiles: Map<string, string[]>,
  coveredPairs: Set<string>,
  targetPackFormat?: number | null
): OrderEdge[] {
  const assetCounts = new Map(
    packs.map((p) => [p.id, assetPathsOf(p, targetPackFormat).size])
  );
  const edges: OrderEdge[] = [];
  for (let i = 0; i < packs.length; i++) {
    for (let j = i + 1; j < packs.length; j++) {
      const a = packs[i];
      const b = packs[j];
      const key = pairKey(a.id, b.id);
      if (coveredPairs.has(key) || !sharedFiles.has(key)) continue;
      const edge = decideWeakOverlap(
        a,
        b,
        assetCounts.get(a.id)!,
        assetCounts.get(b.id)!
      );
      if (edge) edges.push(edge);
    }
  }
  return edges;
}

function decideWeakOverlap(
  a: ResourcePackInput,
  b: ResourcePackInput,
  countA: number,
  countB: number
): OrderEdge | null {
  const aLocal = a.meta.source === 'local';
  const bLocal = b.meta.source === 'local';
  if (aLocal !== bLocal) {
    const [top, bot] = aLocal ? [a, b] : [b, a];
    return {
      aboveId: top.id,
      belowId: bot.id,
      strength: 'weak-overlap',
      reason: `above ${bot.displayName}: local tweak pack`
    };
  }
  if (countA === countB) return null;
  const [tweak, bigger] = countA < countB ? [a, b] : [b, a];
  return {
    aboveId: tweak.id,
    belowId: bigger.id,
    strength: 'weak-overlap',
    reason: `above ${bigger.displayName}: smaller tweak over shared files`
  };
}

/** Returns searchable name/slug variants for matching pack `b` in description text. */
function matchTargetsFor(pack: ResourcePackInput): string[] {
  const raw = [pack.meta.name, pack.displayName, pack.meta.slug ?? ''];
  const out = new Set<string>();
  for (const item of raw) {
    const norm = normalizeText(item);
    if (norm.length >= 3) out.add(norm);
    if (item.includes('-') || item.includes('_')) {
      const spaced = normalizeText(item.replace(/[-_]+/g, ' '));
      if (spaced.length >= 3) out.add(spaced);
    }
  }
  return [...out].sort((x, y) => y.length - x.length);
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
