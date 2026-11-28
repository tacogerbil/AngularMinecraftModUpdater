import { DepEdge, ModRecord } from './types';

/** Test helper: a record with the given links, e.g. `rec('a', ['b'], ['c'])`. */
export function rec(
  id: string,
  required: string[] = [],
  optional: string[] = [],
  extra: Partial<ModRecord> = {}
): ModRecord {
  const deps: DepEdge[] = [
    ...required.map((target) => ({ target, type: 'required' as const })),
    ...optional.map((target) => ({ target, type: 'optional' as const }))
  ];
  return {
    id,
    aliases: [],
    name: id.toUpperCase(),
    url: null,
    isLibrary: false,
    isMod: true,
    deps,
    ...extra
  };
}
