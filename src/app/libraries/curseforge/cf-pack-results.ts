import { CurseforgeFile, CurseforgeMod } from './types.curseforge';
import { ModrinthProject, ModrinthVersion } from '../modrinth/types.modrinth';
import { Interoperability } from '../interop/interoperability';
import {
  OriginalVersion,
  originalFromCurseforgeFile
} from '../original-version/original-version';
import { classifyEnvironment, Environment } from '../environment/environment';
import {
  DownloadChoice,
  projectTypeFromClassId,
  sha1OfCurseforgeFile
} from './cf-pack';

/** One pack file with everything looked up about it. */
export interface ResolvedPackEntry {
  file: CurseforgeFile;
  mod: CurseforgeMod;
  /** Modrinth version with the same sha1, if there is one. */
  modrinthVersion: ModrinthVersion | null;
  /** Project of `modrinthVersion`. */
  modrinthProject: ModrinthProject | null;
  download: DownloadChoice;
}

/** A pack file that can be downloaded: shown as a normal result card. */
export interface KeptPackMod {
  kind: 'mod';
  project: ModrinthProject;
  version: ModrinthVersion;
  environment: Environment;
  /** What the pack had for this file. */
  original: OriginalVersion;
}

/** A pack file with no usable download link. */
export interface ManualPackFile {
  kind: 'manual';
  fileName: string;
  project: ModrinthProject;
}

export type PackResult = KeptPackMod | ManualPackFile;

/**
 * Turns a resolved pack entry into a result that keeps the pack's exact
 * file version (no updating). Dependencies are dropped on purpose: the pack
 * already lists everything it needs.
 */
export function buildPackResult(
  entry: ResolvedPackEntry,
  interop: Interoperability
): PackResult {
  const project = projectFor(entry, interop);
  if (!entry.download.url) {
    return { kind: 'manual', fileName: entry.file.fileName, project };
  }
  return {
    kind: 'mod',
    project,
    version: versionFor(entry, interop, entry.download.url),
    environment: classifyEnvironment({
      projectType: project.project_type,
      modrinthServerSide: entry.modrinthProject?.server_side,
      cfGameVersions: entry.file.gameVersions
    }),
    original: originalFromCurseforgeFile(entry.file)
  };
}

function projectFor(
  entry: ResolvedPackEntry,
  interop: Interoperability
): ModrinthProject {
  if (entry.modrinthProject) return entry.modrinthProject;
  const project = interop.convertCurseforgeToModrinthProject(entry.mod);
  project.project_type = projectTypeFromClassId(entry.mod.classId);
  project.project_url = entry.mod.links?.websiteUrl || project.project_url;
  return project;
}

function versionFor(
  entry: ResolvedPackEntry,
  interop: Interoperability,
  url: string
): ModrinthVersion {
  const base =
    entry.modrinthVersion ??
    interop.convertCurseforgeToModrinthVersion(
      entry.file,
      entry.mod.authors?.[0]?.name
    );
  const sha1 = sha1OfCurseforgeFile(entry.file);
  const matched =
    base.files.find((f) => f.hashes.sha1 === sha1) ?? base.files[0];
  return {
    ...base,
    dependencies: [],
    files: [{ ...matched, url, primary: true }]
  };
}
