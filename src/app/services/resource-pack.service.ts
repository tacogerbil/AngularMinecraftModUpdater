import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import JSZip from 'jszip';
import { sha1 } from 'js-sha1';
import { ModrinthService } from './modrinth.service';
import { CurseforgeService } from './curseforge.service';
import {
  CurseforgeFile,
  CurseforgeMod,
  DependencyType
} from '../libraries/curseforge/types.curseforge';
import {
  ModrinthProject,
  ModrinthVersion
} from '../libraries/modrinth/types.modrinth';
import { parsePackMcmeta } from '../libraries/resourcepacks/pack-format';
import { mergeResourcePacks } from '../libraries/resourcepacks/merge';
import {
  MergePackData,
  PackMcmeta,
  PackMetadata,
  ResourcePackInput
} from '../libraries/resourcepacks/types';

/** Loaded zip pack held in memory by the Resource Packs tab. */
export interface LoadedResourcePack {
  input: ResourcePackInput;
  buffer: ArrayBuffer;
  iconDataUrl: string | null;
  packPng: Uint8Array | null;
}

/** Result of building the merged server resource pack zip. */
export interface BuiltServerPack {
  blob: Blob;
  sizeBytes: number;
  warnings: string[];
  packFormat: number;
}

/**
 * Thin I/O adapter for reading dropped resource pack zips, looking up their
 * Modrinth / CurseForge metadata, and building the merged server pack zip.
 * Ordering and merging logic live in `libraries/resourcepacks/`.
 */
@Injectable({ providedIn: 'root' })
export class ResourcePackService {
  private modrinth = inject(ModrinthService);
  private curseforge = inject(CurseforgeService);

  /** Reads a dropped `.zip` file into a `LoadedResourcePack` (before API lookup). */
  async readZip(file: File, dropIndex: number): Promise<LoadedResourcePack> {
    const buffer = await file.arrayBuffer();
    const id = sha1(buffer);
    const zip = await JSZip.loadAsync(buffer);
    const files = Object.keys(zip.files).filter((k) => !zip.files[k].dir);
    const mcmetaText = await readZipText(zip, 'pack.mcmeta');
    const mcmeta: PackMcmeta | null = mcmetaText
      ? parsePackMcmeta(mcmetaText)
      : null;
    const packPng = await readZipBytes(zip, 'pack.png');
    const iconDataUrl = packPng ? bytesToPngDataUrl(packPng) : null;
    const fallbackName = cleanFileName(file.name);
    const input: ResourcePackInput = {
      id,
      fileName: file.name,
      displayName: fallbackName,
      dropIndex,
      files,
      mcmeta,
      meta: localMetadata(fallbackName, mcmeta)
    };
    return { input, buffer, iconDataUrl, packPng };
  }

  /**
   * Looks up Modrinth metadata in one batch, then lazily checks CurseForge
   * fingerprints only for packs Modrinth did not recognize.
   */
  async lookupMetadata(packs: LoadedResourcePack[]): Promise<void> {
    if (packs.length === 0) return;
    const mrVersions = await this.fetchModrinthVersions(
      packs.map((p) => p.input.id)
    );
    const mrProjects = await this.fetchModrinthProjects(
      [...mrVersions.values()].map((v) => v.project_id)
    );
    const unmatched: LoadedResourcePack[] = [];
    for (const pack of packs) {
      const version = mrVersions.get(pack.input.id);
      if (version) {
        applyModrinthMeta(
          pack,
          version,
          mrProjects.get(version.project_id) ?? null
        );
      } else {
        unmatched.push(pack);
      }
    }
    if (unmatched.length === 0) return;
    await this.lookupCurseforge(unmatched);
  }

  /** Merges packs (top = highest priority) into a downloadable zip blob. */
  async buildMergedZip(
    packsTopToBottom: LoadedResourcePack[],
    targetMcVersion?: string | null
  ): Promise<BuiltServerPack> {
    const mergeInputs: MergePackData[] = await Promise.all(
      packsTopToBottom.map((p) => extractMergeData(p))
    );
    const merged = mergeResourcePacks(mergeInputs, targetMcVersion);
    const outZip = new JSZip();
    for (const [path, bytes] of merged.files) {
      outZip.file(path, bytes);
    }
    const blob = await outZip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    });
    return {
      blob,
      sizeBytes: blob.size,
      warnings: merged.warnings,
      packFormat: merged.packFormat
    };
  }

  private async fetchModrinthVersions(
    hashes: string[]
  ): Promise<Map<string, ModrinthVersion>> {
    const out = new Map<string, ModrinthVersion>();
    if (hashes.length === 0) return out;
    const found = await firstValueFrom(
      this.modrinth.getVersionsFromHashes(hashes)
    );
    for (const [hash, ver] of Object.entries(found)) {
      if (!this.modrinth.isAnnotatedError(ver)) out.set(hash, ver);
    }
    return out;
  }

  private async fetchModrinthProjects(
    ids: string[]
  ): Promise<Map<string, ModrinthProject>> {
    const out = new Map<string, ModrinthProject>();
    const unique = [...new Set(ids)];
    if (unique.length === 0) return out;
    const found = await firstValueFrom(this.modrinth.getProjects(unique));
    for (const [id, proj] of Object.entries(found)) {
      if (!this.modrinth.isAnnotatedError(proj)) out.set(id, proj);
    }
    return out;
  }

  private async lookupCurseforge(
    unmatched: LoadedResourcePack[]
  ): Promise<void> {
    const cfFiles = await Promise.all(
      unmatched.map((p) =>
        firstValueFrom(this.curseforge.getFileFromBuffer(p.buffer))
      )
    );
    const matchedPairs: { pack: LoadedResourcePack; file: CurseforgeFile }[] =
      [];
    cfFiles.forEach((res, i) => {
      if (!this.curseforge.isAnnotatedError(res)) {
        matchedPairs.push({ pack: unmatched[i], file: res });
      }
    });
    if (matchedPairs.length === 0) return;
    const modIds = [...new Set(matchedPairs.map((m) => m.file.modId))];
    const modsMap = await firstValueFrom(this.curseforge.getMods(modIds));
    for (const { pack, file } of matchedPairs) {
      const mod = modsMap[file.modId];
      applyCurseforgeMeta(
        pack,
        file,
        mod && !this.curseforge.isAnnotatedError(mod) ? mod : null
      );
    }
  }
}

async function extractMergeData(
  pack: LoadedResourcePack
): Promise<MergePackData> {
  const zip = await JSZip.loadAsync(pack.buffer);
  const files = new Map<string, Uint8Array>();
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  await Promise.all(
    entries.map(async (entry) => {
      files.set(entry.name, await entry.async('uint8array'));
    })
  );
  return {
    id: pack.input.id,
    name: pack.input.displayName,
    mcmeta: pack.input.mcmeta,
    files,
    packPng: pack.packPng
  };
}

function applyModrinthMeta(
  pack: LoadedResourcePack,
  version: ModrinthVersion,
  project: ModrinthProject | null
): void {
  const name = project?.title || version.name || pack.input.displayName;
  const required = (version.dependencies ?? [])
    .filter((d) => d.dependency_type === 'required' && d.project_id)
    .map((d) => `mr:${d.project_id}`);
  const descParts = [
    project?.description ?? '',
    project?.body ?? '',
    pack.input.mcmeta?.description ?? ''
  ];
  pack.input.displayName = name;
  pack.input.meta = {
    source: 'modrinth',
    projectId: `mr:${version.project_id}`,
    name,
    slug: project?.slug ?? null,
    descriptionText: descParts.filter(Boolean).join('\n'),
    requiredProjectIds: required,
    iconUrl: project?.icon_url ?? null
  };
}

function applyCurseforgeMeta(
  pack: LoadedResourcePack,
  file: CurseforgeFile,
  mod: CurseforgeMod | null
): void {
  const name = mod?.name || file.displayName || pack.input.displayName;
  const required = (file.dependencies ?? [])
    .filter((d) => d.relationType === DependencyType.RequiredDependency)
    .map((d) => `cf:${d.modId}`);
  const descParts = [mod?.summary ?? '', pack.input.mcmeta?.description ?? ''];
  pack.input.displayName = name;
  pack.input.meta = {
    source: 'curseforge',
    projectId: `cf:${file.modId}`,
    name,
    slug: mod?.slug ?? null,
    descriptionText: descParts.filter(Boolean).join('\n'),
    requiredProjectIds: required,
    iconUrl: mod?.logo?.thumbnailUrl ?? mod?.logo?.url ?? null
  };
}

function localMetadata(name: string, mcmeta: PackMcmeta | null): PackMetadata {
  return {
    source: 'local',
    projectId: null,
    name,
    slug: null,
    descriptionText: mcmeta?.description ?? '',
    requiredProjectIds: [],
    iconUrl: null
  };
}

function cleanFileName(fileName: string): string {
  return fileName.replace(/\.zip$/i, '').trim() || fileName;
}

async function readZipText(zip: JSZip, name: string): Promise<string | null> {
  const entry = zip.file(name);
  return entry ? entry.async('string') : null;
}

async function readZipBytes(
  zip: JSZip,
  name: string
): Promise<Uint8Array | null> {
  const entry = zip.file(name);
  return entry ? entry.async('uint8array') : null;
}

function bytesToPngDataUrl(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return `data:image/png;base64,${btoa(binary)}`;
}
