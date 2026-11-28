/** How one mod relates to another. Embedded/tool/include links are not kept. */
export type EdgeType = 'required' | 'optional' | 'incompatible';

/** A dependency link as the source API lists it. */
export interface DepEdge {
  /** Node id of the other mod, e.g. `mr:AANobbMI` or `cf:306612`. */
  target: string;
  type: EdgeType;
}

/** One mod of the user's set, before the graph is built. */
export interface ModRecord {
  /** Node id: `mr:<modrinth project id>` or `cf:<curseforge mod id>`. */
  id: string;
  /** Other ids that name the same mod (merged into this node). */
  aliases: string[];
  name: string;
  url: string | null;
  /** The project is categorised as a library / API. */
  isLibrary: boolean;
  /** False for resource packs and shaders: shown only under a dependent. */
  isMod: boolean;
  deps: DepEdge[];
}

/** Name and link for a mod that is not in the set (a missing dependency). */
export interface Placeholder {
  name: string;
  url: string | null;
}

export interface DepNode {
  id: string;
  name: string;
  url: string | null;
  /** True if the user loaded this mod; false for a missing dependency. */
  inSet: boolean;
  isLibrary: boolean;
  isMod: boolean;
  /** Resolved links; targets are node ids of this graph. */
  deps: DepEdge[];
  requiredBy: string[];
  optionalBy: string[];
  incompatibleWith: string[];
}

export interface DepGraph {
  nodes: Map<string, DepNode>;
}
