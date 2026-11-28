import { ProjectType } from '../modrinth/types.modrinth';
import { CurseforgeFile, HashAlgo } from './types.curseforge';

/** The parts of a CurseForge `manifest.json` this app uses. */
export interface CurseforgeManifest {
  name: string;
  version: string;
  minecraftVersion: string | null;
  files: { projectID: number; fileID: number; required: boolean }[];
}

/** CurseForge class ids of the project types a pack can contain. */
const CLASS_ID_TO_PROJECT_TYPE: Record<number, ProjectType> = {
  6: ProjectType.Mod,
  12: ProjectType.ResourcePack,
  6552: ProjectType.Shader
};

/** True if the parsed JSON is a CurseForge modpack manifest. */
export function isCurseforgeManifest(json: unknown): boolean {
  const manifest = json as { manifestType?: unknown; files?: unknown };
  return (
    !!manifest &&
    typeof manifest === 'object' &&
    manifest.manifestType === 'minecraftModpack' &&
    Array.isArray(manifest.files)
  );
}

/**
 * Parses a CurseForge manifest.
 * @throws Error if the JSON is not a CurseForge modpack manifest.
 */
export function parseCurseforgeManifest(json: any): CurseforgeManifest {
  if (!isCurseforgeManifest(json)) {
    throw new Error('Not a CurseForge modpack manifest');
  }
  return {
    name: json.name ?? 'CurseForge pack',
    version: json.version ?? '',
    minecraftVersion: json.minecraft?.version ?? null,
    files: json.files
      .filter(
        (f: any) =>
          Number.isInteger(f?.projectID) && Number.isInteger(f?.fileID)
      )
      .map((f: any) => ({
        projectID: f.projectID,
        fileID: f.fileID,
        required: f.required !== false
      }))
  };
}

/** Maps a CurseForge class id to a project type; unknown ids count as mods. */
export function projectTypeFromClassId(
  classId: number | undefined
): ProjectType {
  return (
    (classId !== undefined && CLASS_ID_TO_PROJECT_TYPE[classId]) ||
    ProjectType.Mod
  );
}

/** The sha1 of a CurseForge file, or null if the API did not list one. */
export function sha1OfCurseforgeFile(file: CurseforgeFile): string | null {
  return file.hashes?.find((h) => h.algo === HashAlgo.Sha1)?.value ?? null;
}

/** Builds the CDN URL CurseForge serves a file from, from its id and name. */
export function forgecdnUrl(fileId: number, fileName: string): string {
  const folder = Math.floor(fileId / 1000);
  const rest = String(fileId % 1000).padStart(3, '0');
  return `https://mediafilez.forgecdn.net/files/${folder}/${rest}/${encodeURIComponent(fileName)}`;
}

export interface DownloadChoice {
  /** Direct URL, or null if the file has to be fetched by hand. */
  url: string | null;
  source: 'curseforge' | 'modrinth' | 'forgecdn' | 'manual';
}

/**
 * Picks the download URL for a pack file, in this order: the URL the
 * CurseForge API gives, a Modrinth file with the same sha1, the CDN URL
 * built from the file id. If none is usable the file is `manual`.
 *
 * @param file The resolved CurseForge file.
 * @param modrinthUrl URL of the Modrinth file with the same sha1, if any.
 * @param cdnReachable Whether the built CDN URL is known to work. CurseForge
 *   blocks some files there, so it is only tried if this is not false.
 */
export function chooseDownload(
  file: CurseforgeFile,
  modrinthUrl: string | null,
  cdnReachable: boolean = true
): DownloadChoice {
  if (file.downloadUrl) return { url: file.downloadUrl, source: 'curseforge' };
  if (modrinthUrl) return { url: modrinthUrl, source: 'modrinth' };
  if (cdnReachable) {
    return { url: forgecdnUrl(file.id, file.fileName), source: 'forgecdn' };
  }
  return { url: null, source: 'manual' };
}

/** Unresolved-mod message, naming only the services that were really asked. */
export function notFoundMessage(curseforgeTried: boolean): string {
  return curseforgeTried
    ? 'Mod/Hash not found on Modrinth or Curseforge'
    : 'Mod/Hash not found on Modrinth';
}
