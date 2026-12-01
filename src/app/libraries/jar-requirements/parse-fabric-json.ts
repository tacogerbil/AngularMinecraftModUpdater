import { JarRequirements, ModDependency } from './requirements.types';

const LOADER_IDS: Record<string, string> = {
  fabricloader: 'Fabric Loader',
  quilt_loader: 'Quilt Loader'
};

/**
 * Parses `fabric.mod.json` or `quilt.mod.json`.
 *
 * @param text File content.
 * @param source Path inside the jar, copied to the result.
 * @returns The declared requirements (`depends` as required, `breaks` as
 *   incompatible). `java` is skipped. Never throws; bad JSON gives an
 *   empty result.
 */
export function parseFabricJson(text: string, source: string): JarRequirements {
  const result: JarRequirements = { source, mods: [] };
  const root = safeParse(text);
  const quilt = asRecord(root['quilt_loader']);
  const scope = Object.keys(quilt).length > 0 ? quilt : root;
  const entries = [
    ...entriesOf(scope['depends'], 'required'),
    ...entriesOf(scope['breaks'], 'incompatible')
  ];
  for (const dep of entries) place(result, dep);
  return result;
}

function place(result: JarRequirements, dep: ModDependency): void {
  if (dep.id === 'java') return;
  if (dep.kind === 'required' && dep.id === 'minecraft') {
    result.minecraft = dep.range;
  } else if (dep.kind === 'required' && LOADER_IDS[dep.id]) {
    result.loader = { name: LOADER_IDS[dep.id], range: dep.range };
  } else {
    result.mods.push(dep);
  }
}

function entriesOf(
  value: unknown,
  kind: ModDependency['kind']
): ModDependency[] {
  if (Array.isArray(value)) return value.flatMap((v) => quiltEntry(v, kind));
  return Object.entries(asRecord(value)).map(([id, range]) => ({
    id,
    range: rangeText(range),
    kind
  }));
}

/** Quilt lists deps as strings or `{ id, versions, optional }` objects. */
function quiltEntry(v: unknown, kind: ModDependency['kind']): ModDependency[] {
  if (typeof v === 'string') return [{ id: v, range: '*', kind }];
  const obj = asRecord(v);
  if (typeof obj['id'] !== 'string') return [];
  const optional = obj['optional'] === true && kind === 'required';
  return [
    {
      id: obj['id'],
      range: rangeText(obj['versions']),
      kind: optional ? 'optional' : kind
    }
  ];
}

/** A range is a string or an array of strings (any of them may match). */
function rangeText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const parts = value.filter((v): v is string => typeof v === 'string');
    return parts.length > 0 ? parts.join(' || ') : '*';
  }
  return '*';
}

function safeParse(text: string): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return {};
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
