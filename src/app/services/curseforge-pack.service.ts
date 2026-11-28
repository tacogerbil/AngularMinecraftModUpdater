import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CurseforgeService } from './curseforge.service';
import { ModrinthService } from './modrinth.service';
import { InteroperabilityService } from './interoperability.service';
import { PackMode } from './packMode.service';
import { AnnotatedError } from '../libraries/BaseApiProvider';
import {
  CurseforgeFile,
  CurseforgeMod
} from '../libraries/curseforge/types.curseforge';
import {
  ModrinthProject,
  ModrinthVersion
} from '../libraries/modrinth/types.modrinth';
import {
  chooseDownload,
  CurseforgeManifest,
  sha1OfCurseforgeFile
} from '../libraries/curseforge/cf-pack';
import {
  buildPackResult,
  KeptPackMod,
  ManualPackFile,
  ResolvedPackEntry
} from '../libraries/curseforge/cf-pack-results';
import { toProxiedUrl } from '../libraries/cdn-proxy';

export interface PackFileFailure {
  fileID: number;
  error: AnnotatedError;
}

/** A pack file for the normal updater: sha1 + name, plus its CurseForge file. */
export interface PackHashItem {
  hash: string;
  name: string;
  /** The resolved CurseForge file, so a Modrinth miss can fall back to it. */
  cfFile?: CurseforgeFile;
}

/** What a pack turned into, depending on the pack mode. */
export interface PackOutcome {
  /** Update mode: sha1 + file name of each file, for the normal updater. */
  hashes: PackHashItem[];
  /** Keep mode: files with a download link, shown as results. */
  kept: KeptPackMod[];
  /** Keep mode: files without a download link. */
  manual: ManualPackFile[];
  failures: PackFileFailure[];
}

/**
 * Looks up the files of a CurseForge pack (CurseForge API, Modrinth API and
 * the same-origin CDN proxy). Holds no pack logic: see `cf-pack*.ts`.
 */
@Injectable({ providedIn: 'root' })
export class CurseforgePackService {
  private curseforge = inject(CurseforgeService);
  private modrinth = inject(ModrinthService);
  private interoperability = inject(InteroperabilityService);

  /** Resolves a pack's files and prepares them for the chosen mode. */
  async processPack(
    manifest: CurseforgeManifest,
    mode: PackMode
  ): Promise<PackOutcome> {
    const { files, failures } = await this.resolveFiles(manifest);
    const outcome: PackOutcome = { hashes: [], kept: [], manual: [], failures };
    if (mode === PackMode.update) {
      outcome.hashes = toHashes(files, failures);
      return outcome;
    }
    const resolved = await this.resolveEntries(files);
    outcome.failures = [...failures, ...resolved.failures];
    for (const entry of resolved.entries) {
      const result = buildPackResult(entry, this.interoperability);
      if (result.kind === 'mod') outcome.kept.push(result);
      else outcome.manual.push(result);
    }
    return outcome;
  }

  /** Resolves every `fileID` of the manifest; failures are listed apart. */
  async resolveFiles(
    manifest: CurseforgeManifest
  ): Promise<{ files: CurseforgeFile[]; failures: PackFileFailure[] }> {
    const results = await Promise.all(
      manifest.files.map((f) =>
        firstValueFrom(this.curseforge.getFileFromIndex(f.fileID))
      )
    );
    const files: CurseforgeFile[] = [];
    const failures: PackFileFailure[] = [];
    results.forEach((result, i) => {
      if (this.curseforge.isAnnotatedError(result)) {
        failures.push({ fileID: manifest.files[i].fileID, error: result });
      } else {
        files.push(result);
      }
    });
    return { files, failures };
  }

  /**
   * Adds mod, Modrinth match and download choice to each file.
   * Files whose CurseForge mod cannot be loaded are returned in `failures`.
   */
  async resolveEntries(files: CurseforgeFile[]): Promise<{
    entries: ResolvedPackEntry[];
    failures: PackFileFailure[];
  }> {
    const [mods, matches] = await Promise.all([
      this.loadMods(files),
      this.loadModrinthMatches(files)
    ]);
    const entries: ResolvedPackEntry[] = [];
    const failures: PackFileFailure[] = [];
    for (const file of files) {
      const mod = mods.get(file.modId);
      if (!mod) {
        failures.push({
          fileID: file.id,
          error: { error: { message: 'Mod not found', status: 404 } }
        });
        continue;
      }
      const match = matches.get(sha1OfCurseforgeFile(file) ?? '');
      const modrinthUrl = match ? primaryUrl(match.version, file) : null;
      const cdnReachable =
        file.downloadUrl || modrinthUrl ? true : await this.cdnReachable(file);
      entries.push({
        file,
        mod,
        modrinthVersion: match?.version ?? null,
        modrinthProject: match?.project ?? null,
        download: chooseDownload(file, modrinthUrl, cdnReachable)
      });
    }
    return { entries, failures };
  }

  private async loadMods(
    files: CurseforgeFile[]
  ): Promise<Map<number, CurseforgeMod>> {
    const ids = [...new Set(files.map((f) => f.modId))];
    const results = await Promise.all(
      ids.map((id) => firstValueFrom(this.curseforge.getMod(id)))
    );
    const mods = new Map<number, CurseforgeMod>();
    results.forEach((mod, i) => {
      if (!this.curseforge.isAnnotatedError(mod)) mods.set(ids[i], mod);
    });
    return mods;
  }

  /** Finds the Modrinth version and project of each file by its sha1. */
  private async loadModrinthMatches(
    files: CurseforgeFile[]
  ): Promise<
    Map<string, { version: ModrinthVersion; project: ModrinthProject }>
  > {
    const hashes = files
      .map(sha1OfCurseforgeFile)
      .filter((h): h is string => h !== null);
    const versions = await Promise.all(
      hashes.map((h) => firstValueFrom(this.modrinth.getVersionFromHash(h)))
    );
    const matches = new Map<
      string,
      { version: ModrinthVersion; project: ModrinthProject }
    >();
    await Promise.all(
      versions.map(async (version, i) => {
        if (this.modrinth.isAnnotatedError(version)) return;
        const project = await firstValueFrom(
          this.modrinth.getProject(version.project_id)
        );
        if (!this.modrinth.isAnnotatedError(project)) {
          matches.set(hashes[i], { version, project });
        }
      })
    );
    return matches;
  }

  /**
   * Checks through the same-origin proxy whether the CDN serves the file
   * (CurseForge blocks some files there). Never true for an HTML answer,
   * which is what a dev server without the proxy would return.
   */
  private async cdnReachable(file: CurseforgeFile): Promise<boolean> {
    const url = chooseDownload(file, null).url;
    if (!url) return false;
    try {
      const res = await fetch(toProxiedUrl(url), { method: 'HEAD' });
      const type = res.headers.get('content-type') ?? '';
      return res.ok && !type.includes('text/html');
    } catch {
      return false;
    }
  }
}

/** URL of the Modrinth file that has the same sha1 as the CurseForge file. */
function primaryUrl(
  version: ModrinthVersion,
  file: CurseforgeFile
): string | null {
  const sha1 = sha1OfCurseforgeFile(file);
  const match = version.files.find((f) => f.hashes.sha1 === sha1);
  return (match ?? version.files[0])?.url ?? null;
}

/** sha1 + file name of each file; files without a sha1 become failures. */
function toHashes(
  files: CurseforgeFile[],
  failures: PackFileFailure[]
): PackHashItem[] {
  const hashes: PackHashItem[] = [];
  for (const file of files) {
    const hash = sha1OfCurseforgeFile(file);
    if (hash) {
      hashes.push({ hash, name: file.fileName, cfFile: file });
    } else {
      failures.push({
        fileID: file.id,
        error: { error: { message: 'File has no sha1 hash', status: 0 } }
      });
    }
  }
  return hashes;
}
