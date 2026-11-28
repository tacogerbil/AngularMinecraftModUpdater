import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { sha1 } from 'js-sha1';
import { CurseforgeService } from './curseforge.service';
import { ModrinthService } from './modrinth.service';
import { CurseforgePackService } from './curseforge-pack.service';
import { readCurseforgeManifest } from '../libraries/curseforge/cf-pack-reader';
import {
  CurseforgeManifest,
  sha1OfCurseforgeFile
} from '../libraries/curseforge/cf-pack';
import {
  CurseforgeFile,
  CurseforgeMod
} from '../libraries/curseforge/types.curseforge';
import {
  ModrinthProject,
  ModrinthVersion
} from '../libraries/modrinth/types.modrinth';
import { buildGraph } from '../libraries/dependency-graph/build-graph';
import {
  curseforgeId,
  curseforgePlaceholder,
  curseforgeRecord,
  modrinthId,
  modrinthPlaceholder,
  modrinthRecord
} from '../libraries/dependency-graph/records';
import {
  DepGraph,
  ModRecord,
  Placeholder
} from '../libraries/dependency-graph/types';

/** What the loaded files contain, before any lookup. */
interface Sources {
  /** sha1 of every jar and Modrinth pack entry. */
  hashes: Set<string>;
  jars: { file: File; sha1: string }[];
  curseforgePacks: CurseforgeManifest[];
}

export interface DependencyMapResult {
  graph: DepGraph;
  /** Things the user should know, e.g. files that could not be looked up. */
  notes: string[];
}

/**
 * Looks up the dependencies of the loaded mods (Modrinth and CurseForge APIs,
 * batched) and builds the graph. Graph logic lives in
 * `libraries/dependency-graph`; this class only does the I/O.
 */
@Injectable({ providedIn: 'root' })
export class DependencyMapService {
  private modrinth = inject(ModrinthService);
  private curseforge = inject(CurseforgeService);
  private curseforgePacks = inject(CurseforgePackService);

  /** Builds the dependency graph of the mods in the given files. */
  async build(files: File[]): Promise<DependencyMapResult> {
    const notes: string[] = [];
    const sources = await this.readSources(files);
    const versions = await this.modrinthVersions([...sources.hashes]);
    const matched = new Set(versions.keys());
    const cfFiles = await this.curseforgeFiles(
      sources,
      sources.jars.filter((j) => !matched.has(j.sha1)),
      notes
    );
    const cfMatches = await this.modrinthMatches(cfFiles);
    const [projects, mods] = await Promise.all([
      this.modrinthProjects(
        [...versions.values(), ...cfMatches.values()].map((v) => v.project_id)
      ),
      this.curseforgeMods(cfFiles.map((f) => f.modId))
    ]);
    const aliases = aliasesOf(cfMatches, versions.size > 0);
    const records: ModRecord[] = [
      ...[...versions.values()].map((v) =>
        modrinthRecord(v, projects.get(v.project_id) ?? null)
      ),
      ...cfFiles.map((f) =>
        curseforgeRecord(
          f,
          mods.get(f.modId) ?? null,
          aliases.get(f.id),
          projects.get(cfMatches.get(f.id)?.project_id ?? '') ?? null
        )
      )
    ];
    const placeholders = await this.missingNames(buildGraph(records));
    return { graph: buildGraph(records, placeholders), notes };
  }

  /** Sorts the files into jars, Modrinth packs and CurseForge packs. */
  private async readSources(files: File[]): Promise<Sources> {
    const sources: Sources = {
      hashes: new Set(),
      jars: [],
      curseforgePacks: []
    };
    for (const file of files) {
      const buffer = await file.arrayBuffer();
      const name = file.name.toLowerCase();
      const isJson = name.endsWith('.json');
      const isZip = name.endsWith('.zip') || name.endsWith('.mrpack');
      if (isJson || isZip) {
        const manifest = await readCurseforgeManifest(buffer, isJson);
        if (manifest) {
          sources.curseforgePacks.push(manifest);
          continue;
        }
        const packHashes = await this.modrinthPackHashes(buffer, isJson);
        if (packHashes) {
          packHashes.forEach((h) => sources.hashes.add(h));
          continue;
        }
        if (isJson) continue;
      }
      const hash = sha1(buffer);
      sources.hashes.add(hash);
      sources.jars.push({ file, sha1: hash });
    }
    return sources;
  }

  /** sha1 of each file of a Modrinth pack, or null if it is not one. */
  private async modrinthPackHashes(
    buffer: ArrayBuffer,
    isJson: boolean
  ): Promise<string[] | null> {
    try {
      const pack = await this.modrinth.parseMrpack(buffer, isJson);
      if (this.modrinth.isAnnotatedError(pack) || !pack.formatVersion) {
        return null;
      }
      return pack.files.map((f) => f.hashes['sha1']).filter(Boolean);
    } catch {
      return null;
    }
  }

  /** One batched lookup: Modrinth version of each sha1 (misses left out). */
  private async modrinthVersions(
    hashes: string[]
  ): Promise<Map<string, ModrinthVersion>> {
    const found = await firstValueFrom(
      this.modrinth.getVersionsFromHashes(hashes)
    );
    const versions = new Map<string, ModrinthVersion>();
    for (const [hash, version] of Object.entries(found)) {
      if (!this.modrinth.isAnnotatedError(version)) versions.set(hash, version);
    }
    return versions;
  }

  private async modrinthProjects(
    ids: string[]
  ): Promise<Map<string, ModrinthProject>> {
    const found = await firstValueFrom(this.modrinth.getProjects(ids));
    const projects = new Map<string, ModrinthProject>();
    for (const [id, project] of Object.entries(found)) {
      if (!this.modrinth.isAnnotatedError(project)) projects.set(id, project);
    }
    return projects;
  }

  /** CurseForge files of the packs, plus jars Modrinth did not know. */
  private async curseforgeFiles(
    sources: Sources,
    unmatchedJars: Sources['jars'],
    notes: string[]
  ): Promise<CurseforgeFile[]> {
    const files = new Map<number, CurseforgeFile>();
    for (const manifest of sources.curseforgePacks) {
      const resolved = await this.curseforgePacks.resolveFiles(manifest);
      resolved.files.forEach((f) => files.set(f.id, f));
      if (resolved.failures.length) {
        notes.push(
          `${resolved.failures.length} file(s) of "${manifest.name}" could not be loaded from CurseForge.`
        );
      }
    }
    const fromJars = await Promise.all(
      unmatchedJars.map(async ({ file }) =>
        firstValueFrom(
          this.curseforge.getFileFromBuffer(await file.arrayBuffer())
        )
      )
    );
    for (const found of fromJars) {
      if (!this.curseforge.isAnnotatedError(found)) files.set(found.id, found);
    }
    return [...files.values()];
  }

  private async curseforgeMods(
    modIds: number[]
  ): Promise<Map<number, CurseforgeMod>> {
    const found = await firstValueFrom(this.curseforge.getMods(modIds));
    const mods = new Map<number, CurseforgeMod>();
    for (const [id, mod] of Object.entries(found)) {
      if (!this.curseforge.isAnnotatedError(mod)) mods.set(Number(id), mod);
    }
    return mods;
  }

  /**
   * Modrinth versions with the same sha1 as the CurseForge files, by CF file
   * id. Modrinth's categories are preferred for the library check.
   */
  private async modrinthMatches(
    cfFiles: CurseforgeFile[]
  ): Promise<Map<number, ModrinthVersion>> {
    const matches = new Map<number, ModrinthVersion>();
    if (cfFiles.length === 0) return matches;
    const hashes = cfFiles
      .map(sha1OfCurseforgeFile)
      .filter(Boolean) as string[];
    const versions = await this.modrinthVersions(hashes);
    for (const file of cfFiles) {
      const version = versions.get(sha1OfCurseforgeFile(file) ?? '');
      if (version) matches.set(file.id, version);
    }
    return matches;
  }

  /** Names the missing dependencies: one batched lookup per source. */
  private async missingNames(
    graph: DepGraph
  ): Promise<Record<string, Placeholder>> {
    const missing = [...graph.nodes.values()].filter((n) => !n.inSet);
    const mrIds = missing
      .filter((n) => n.id.startsWith('mr:'))
      .map((n) => n.id.slice(3));
    const cfIds = missing
      .filter((n) => n.id.startsWith('cf:'))
      .map((n) => Number(n.id.slice(3)));
    const [projects, mods] = await Promise.all([
      this.modrinthProjects(mrIds),
      this.curseforgeMods(cfIds)
    ]);
    const names: Record<string, Placeholder> = {};
    projects.forEach(
      (p, id) => (names[modrinthId(id)] = modrinthPlaceholder(p))
    );
    mods.forEach(
      (m, id) => (names[curseforgeId(id)] = curseforgePlaceholder(m))
    );
    return names;
  }
}

/**
 * Node ids to merge CurseForge files into. Only used when the set also has
 * Modrinth mods; otherwise CF nodes keep their own ids.
 */
function aliasesOf(
  matches: Map<number, ModrinthVersion>,
  hasModrinthMods: boolean
): Map<number, string> {
  const aliases = new Map<number, string>();
  if (!hasModrinthMods) return aliases;
  for (const [fileId, version] of matches) {
    aliases.set(fileId, modrinthId(version.project_id));
  }
  return aliases;
}
