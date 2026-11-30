import { compatibleLoaders } from '../../libraries/loader-compat';
import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FilesService } from '../../services/files.service';
import {
  catchError,
  concatMap,
  delay,
  finalize,
  firstValueFrom,
  forkJoin,
  from,
  last,
  map,
  Observable,
  of,
  Subject,
  Subscription,
  tap
} from 'rxjs';
import {
  MinecraftVersion,
  VersionsService
} from '../../services/versions.service';
import { HttpClient } from '@angular/common/http';
import { needsEnvironmentScrape } from '../../libraries/cf-environment/cf-environment';
import { CfEnvironmentService } from '../../services/cf-environment.service';
import { AnnotatedError } from '../../libraries/BaseApiProvider';
import {
  Modpack,
  ModrinthProject,
  ModrinthVersion,
  ProjectType
} from '../../libraries/modrinth/types.modrinth';
import { View } from '../mod-card/mod-card.component';
import JSZip from 'jszip';
import { sha1 } from 'js-sha1';
import { saveAs } from 'file-saver';
import { Loader, LoaderService } from '../../services/loader.service';
import Swal from 'sweetalert2';
import { ModrinthService } from '../../services/modrinth.service';
import { CurseforgeService } from '../../services/curseforge.service';
import { GitHubService } from '../../services/github.service';
import { InteroperabilityService } from '../../services/interoperability.service';
import {
  CurseforgeFile,
  CurseforgeMod,
  ModFileIndex
} from '../../libraries/curseforge/types.curseforge';
import {
  filterIndexesByLoader,
  filterIndexesByVersion
} from '../../libraries/curseforge/cf-indexes';
import {
  compareSites,
  describeComparison,
  newestTimestamp,
  Site,
  swapSite
} from '../../libraries/site-compare/site-compare';
import { CurseforgeSupportService } from '../../services/curseforgeSupport.service';
import { DependencyInputService } from '../../services/dependency-input.service';
import { PackMode, PackModeService } from '../../services/packMode.service';
import {
  CurseforgePackService,
  PackHashItem
} from '../../services/curseforge-pack.service';
import {
  CurseforgeManifest,
  notFoundMessage
} from '../../libraries/curseforge/cf-pack';
import { readCurseforgeManifest } from '../../libraries/curseforge/cf-pack-reader';
import {
  KeptPackMod,
  ManualPackFile
} from '../../libraries/curseforge/cf-pack-results';
import {
  classifyEnvironment,
  Environment,
  groupByResultGroup,
  ResultGroup
} from '../../libraries/environment/environment';
import { toProxiedUrl } from '../../libraries/cdn-proxy';
import { CollapseState } from '../../libraries/collapse/collapse-state';
import {
  readItemCap,
  SkipQueue,
  skippedMessage,
  splitByCap
} from '../../libraries/rate-limit-skip/rate-limit-skip';
import {
  collectDependencyIds,
  connectorReplacement,
  FORGIFIED_FABRIC_API_ID,
  FORGIFIED_LABEL,
  dependencyNote,
  describeOtherLoader,
  fallbackLoaders,
  filterBuilds,
  pickFallbackBuilds
} from '../../libraries/loader-fallback/loader-fallback';
import {
  enrichFromModrinth,
  OriginalVersion,
  originalFromCurseforgeFile
} from '../../libraries/original-version/original-version';

export enum SortOption {
  Default = 'Default Order',
  NameAsc = 'Name (A-Z)',
  NameDesc = 'Name (Z-A)',
  LastUpdated = 'Last Updated',
  Downloads = 'Downloads',
  Type = 'Project Type'
}

export interface Mod {
  versions: ExtendedVersion[];
  project: ModrinthProject;
  isDependency: boolean;
  originalFile?: File;
  environment?: Environment;
  /** Site the shown `versions` come from (set when both sites have a file). */
  site?: Site;
  /** The other site's files, for the card's switch button. */
  alternative?: { site: Site; versions: ExtendedVersion[] };
  /** "Newer on CurseForge (+3 months)"; null when the sites are level. */
  siteBadge?: string | null;
  /** Set when the files are for another loader: "Fabric build for 1.21.1 - you selected NeoForge". */
  loaderNote?: string;
  /** Loader id of the files when it is not the selected loader (cards and their dependencies). */
  otherLoader?: string;
  /** Extra hint, for example for Fabric API on Connector setups. */
  note?: string;
  /** What the input (jar / pack entry) had, shown under the title. */
  original?: OriginalVersion;
}

/** A mod without a build for the selected loader, kept to look for other loaders later. */
type FallbackCandidate =
  | { source: 'modrinth'; project: ModrinthProject; installed: ModrinthVersion }
  | { source: 'curseforge'; mod: CurseforgeMod; installed: CurseforgeFile };

/** Builds of a mod for the selected MC version on another loader. */
interface OtherLoaderBuild {
  project: ModrinthProject;
  versions: ModrinthVersion[];
  installed: ModrinthVersion;
  loader: string;
  environment: Environment;
  site?: Site;
}

type CurseforgeCandidate =
  | { kind: 'ok'; mod: CurseforgeMod; targetFiles: CurseforgeFile[] }
  | { kind: 'invalidLoader'; mod: CurseforgeMod }
  | { kind: 'unavailable'; mod: CurseforgeMod }
  | { kind: 'none' };
/** True for dropped json files (modpack manifests). */
const isJsonManifest = (file: File) =>
  file.type === 'application/json' || file.name.endsWith('.json');

/** A pack file's hash, tagged with the pack it came from. */
export type ModpackHashItem = PackHashItem & { modpackFile: string };

export interface ModSection {
  key: ResultGroup;
  title: string;
  mods: Mod[];
}

const SECTION_TITLES: [ResultGroup, string][] = [
  ['client-side', 'Client-side'],
  ['client-server', 'Client-server'],
  ['unknown', 'Unknown environment'],
  ['other', 'Resource packs / shaders / datapacks']
];

export interface UnavailableMod {
  file: File;
  project_url: string;
  project: ModrinthProject;
}

export interface UnresolvedMod {
  file: File;
  slug: string | undefined;
  annotation: AnnotatedError | null;
}

@Component({
  selector: 'app-mod-panel',
  templateUrl: './mod-panel.component.html',
  styleUrls: ['./mod-panel.component.css'],
  standalone: false
})
export class ModPanelComponent implements OnInit, OnDestroy {
  availableMods: Mod[] = []; // Stores all mods that are available for the selected mc version
  unavailableMods: UnavailableMod[] = []; // Stores all mods that are not available for the selected mc version
  invalidLoaderMods: UnavailableMod[] = []; // Stores all mods that are not available for the selected loader
  unresolvedMods: UnresolvedMod[] = []; // Stores all mods that could not be resolved (network error, etc.)
  manualDownloads: UnavailableMod[] = []; // CurseForge pack files with no direct download link
  private fallbackCandidates = new Map<File, FallbackCandidate[]>();

  loading = false; // Whether the site is currently processing mods
  loadingPercent: number = 1; //

  order: string[] = ['versions[0].versionStatus', 'project.title']; // Stores the order of the available mods list
  searchTerm = '';
  sortOption: SortOption = SortOption.Default;
  readonly sortOptions = Object.values(SortOption);

  files: File[] = [];
  processedFilesNames: string[] = [];
  private transientErrorFiles = new Map<string, AnnotatedError>();
  toProcess: File[] = [];
  /** Items cut from a run to stay under the rate limit; "Scan these" runs them. */
  skipped = new SkipQueue<File, ModpackHashItem>();
  /** Modrinth version found by sha1 for each processed file (for the card's original line). */
  private installedVersions = new WeakMap<File, ModrinthVersion>();
  collapse = new CollapseState();
  /** Items per run; a test can lower it through localStorage (read once). */
  private readonly itemCap = readItemCap(localStorage);
  mcVersions: MinecraftVersion[] = [];
  loader!: Loader;
  curseforgeSupport: boolean = false;
  packMode: PackMode = PackMode.update;
  availableModsView: View = window.innerWidth < 1200 ? View.Grid : View.List;
  showScriptGenerator: boolean = false;
  filesSubscription!: Subscription;
  versionsSubscription!: Subscription;
  loaderSubscription!: Subscription;
  curseforgeSupscription!: Subscription;
  packModeSubscription!: Subscription;
  private finishedSubscription?: Subscription;
  private percentSubscription?: Subscription;

  constructor() {}

  private filesService = inject(FilesService);
  private versionsService = inject(VersionsService);
  private loaderService = inject(LoaderService);
  private curseforgeSupportService = inject(CurseforgeSupportService);
  private packModeService = inject(PackModeService);
  private dependencyInput = inject(DependencyInputService);
  private curseforgePacks = inject(CurseforgePackService);
  private http = inject(HttpClient);
  private modrinth = inject(ModrinthService);
  private curseforge = inject(CurseforgeService);
  private cfEnvironment = inject(CfEnvironmentService);
  private github = inject(GitHubService);
  private interoperability = inject(InteroperabilityService);

  get filteredAvailableMods() {
    if (!this.searchTerm) {
      return this.availableMods;
    }
    // A simple fuzzy search
    return this.availableMods.filter((mod) =>
      mod.project.title.toLowerCase().includes(this.searchTerm.toLowerCase())
    );
  }

  get primaryMods() {
    return this.filteredAvailableMods.filter(
      (mod) => !mod.isDependency && !mod.otherLoader
    );
  }

  get selectedMcVersion(): string {
    return this.mcVersions.find((v) => v.selected)?.version ?? '';
  }

  /** Mods found only on another loader for the selected MC version. */
  get otherLoaderMods() {
    return this.filteredAvailableMods.filter(
      (mod) => !mod.isDependency && !!mod.otherLoader
    );
  }

  /** Dependencies of the other-loader mods (own list, not the main dependencies). */
  get otherLoaderDependencies() {
    return this.filteredAvailableMods.filter(
      (mod) => mod.isDependency && !!mod.otherLoader
    );
  }

  get dependencyMods() {
    return this.filteredAvailableMods.filter(
      (mod) => mod.isDependency && !mod.otherLoader
    );
  }

  /** Non-empty result sections (by environment / project type) for the template. */
  get modSections(): ModSection[] {
    const groups = groupByResultGroup(this.primaryMods);
    return SECTION_TITLES.map(([key, title]) => ({
      key,
      title,
      mods: groups[key]
    })).filter((section) => section.mods.length > 0);
  }

  /**
   * Resets all lists
   */
  resetLists() {
    this.availableMods = [];
    this.unavailableMods = [];
    this.invalidLoaderMods = [];
    this.unresolvedMods = [];
    this.manualDownloads = [];
    this.fallbackCandidates.clear();
    this.processedFilesNames = [];
    this.transientErrorFiles.clear();
    this.toProcess = [];
    this.skipped.clear();
  }

  updateSort(option: SortOption) {
    this.sortOption = option;
    switch (option) {
      case SortOption.NameAsc:
        this.order = ['project.title'];
        break;
      case SortOption.NameDesc:
        this.order = ['-project.title'];
        break;
      case SortOption.LastUpdated:
        this.order = ['-project.date_modified'];
        break;
      case SortOption.Downloads:
        this.order = ['-project.downloads'];
        break;
      case SortOption.Type:
        this.order = ['project.project_type', 'project.title'];
        break;
      default:
        this.order = ['versions[0].versionStatus', 'project.title'];
        break;
    }
  }

  ngOnInit() {
    // thy fates shall be intertwined
    this.filesSubscription = this.filesService.files.subscribe((files) => {
      this.files = files;
    });
    this.versionsSubscription = this.versionsService.versions.subscribe(
      (versions) => {
        this.mcVersions = versions;
        this.resetLists();
      }
    );
    this.loaderSubscription = this.loaderService.loader.subscribe((loader) => {
      this.loader = loader;
      this.resetLists();
    });
    this.curseforgeSupscription =
      this.curseforgeSupportService.support.subscribe((support) => {
        this.curseforgeSupport = support;
      });
    this.packModeSubscription = this.packModeService.packMode.subscribe(
      (mode) => {
        this.packMode = mode;
      }
    );
  }

  ngOnDestroy() {
    // I’m choosing to live my life without limits (memory leaks that is)
    this.filesSubscription.unsubscribe();
    this.versionsSubscription.unsubscribe();
    this.loaderSubscription.unsubscribe();
    this.curseforgeSupscription.unsubscribe();
    this.packModeSubscription.unsubscribe();
    this.finishedSubscription?.unsubscribe();
    this.percentSubscription?.unsubscribe();
  }

  /**
   * Handles request errors
   * @param file The file that caused the error
   * @param error Optional annotated error details
   */
  handleRequestError(file: File, error?: AnnotatedError) {
    // Mark file as having a transient error so it won't be marked as processed and can be retried
    if (error) {
      this.transientErrorFiles.set(file.name, error);
    } else {
      this.transientErrorFiles.set(file.name, {
        error: { message: 'Transient request failure', status: 500 }
      });
    }
    const processedIdx = this.processedFilesNames.indexOf(file.name);
    if (processedIdx !== -1) {
      this.processedFilesNames.splice(processedIdx, 1);
    }
    const toProcessIdx = this.toProcess.indexOf(file);
    if (toProcessIdx !== -1) {
      this.toProcess.splice(toProcessIdx, 1);
    }
  }

  /**
   * Removes files that have already been processed from the files list
   */
  filterProcessed() {
    const prevLen = this.files.length;
    // Remove already processed files. This is done to prevent duplicates
    this.files = this.files.filter(
      (file) => this.processedFilesNames.indexOf(file.name) == -1
    ); // Remove already processed files
    // Remove files that will be reprocessed from the unresolved mods list
    this.unresolvedMods = this.unresolvedMods.filter(
      (um) => this.files.map((file) => file.name).indexOf(um.file.name) == -1
    );
    // Propagate the changes to the files service
    this.filesService.setFiles(this.files);

    if (prevLen != this.files.length) {
      // If there were duplicates
      const skipped = prevLen - this.files.length;
      const message =
        `Skipping ${skipped} file` +
        (skipped > 1 ? 's that were' : ' that was') +
        ' already processed';
      console.log(message);
      Swal.fire({
        position: 'top-end',
        icon: 'warning',
        title: message,
        showConfirmButton: false,
        timer: 3000,
        backdrop: `rgba(0, 0, 0, 0.0)`
      });
    }
  }

  /**
   * Processes a file using Modrinth API with GitHub and Curseforge fallbacks
   * @param file The file to process
   * @param mcVersion The selected minecraft version
   * @param hash The hash of the file
   * @param cfFile The already resolved CurseForge file (CurseForge pack items)
   * @param original What the input had; defaults to the file's own name
   */
  async processFile(
    file: File,
    mcVersion: MinecraftVersion,
    hash?: string,
    cfFile?: CurseforgeFile,
    original?: OriginalVersion
  ): Promise<boolean> {
    const found = await this.lookupFile(file, mcVersion, hash, cfFile);
    this.attachOriginal(file, original ?? { fileName: file.name });
    return found;
  }

  /** Puts the original on the cards made from `file`, enriched from its Modrinth version if known. */
  private attachOriginal(file: File, original: OriginalVersion) {
    const installed = this.installedVersions.get(file);
    const full = installed ? enrichFromModrinth(original, installed) : original;
    for (const mod of this.availableMods) {
      if (mod.originalFile === file) mod.original = full;
    }
  }

  private async lookupFile(
    file: File,
    mcVersion: MinecraftVersion,
    hash?: string,
    cfFile?: CurseforgeFile
  ): Promise<boolean> {
    const reader = new FileReader();
    let fileHash: string;
    let fileBuffer: ArrayBuffer | null = null;

    if (hash == null) {
      fileBuffer = await new Promise<ArrayBuffer | null>((resolve, reject) => {
        reader.onload = (e) => resolve(e.target?.result as ArrayBuffer);
        reader.onerror = () =>
          reject(new Error(`Error reading file ${file.name}`));
        reader.readAsArrayBuffer(file);
      });

      if (!fileBuffer) {
        console.error(`Could not read ${file.name}`);
        this.unresolvedMods.push({
          file,
          slug: undefined,
          annotation: { error: { status: 0, message: 'Could not read file' } }
        });
        return false;
      }

      fileHash = sha1(fileBuffer);
    } else {
      fileHash = hash;
    }

    try {
      // Try GitHub first for pattern-matched files (more specific)
      const githubResult = await this.tryGitHub(file, mcVersion);
      if (githubResult) {
        return true;
      }

      // Try Modrinth second
      const modrinthResult = await this.tryModrinth(fileHash, file, mcVersion);
      if (modrinthResult) {
        await this.attachCurseforgeAlternative(
          file,
          mcVersion,
          fileBuffer,
          cfFile
        );
        return true;
      }

      // If Modrinth fails, try Curseforge: by fingerprint for dropped files,
      // directly for CurseForge pack items
      const canTryCurseforge =
        this.curseforgeSupport && (fileBuffer != null || cfFile != null);
      if (canTryCurseforge) {
        const curseforgeResult = cfFile
          ? await this.tryCurseforgeFile(cfFile, file, mcVersion)
          : await this.tryCurseforge(fileBuffer!, file, mcVersion);
        if (curseforgeResult) return true;
      }

      if (await this.tryOtherLoader(file, mcVersion)) return true;

      if (
        !this.invalidLoaderMods.some((m) => m.file.name === file.name) &&
        !this.unavailableMods.some((m) => m.file.name === file.name)
      ) {
        const transientError = this.transientErrorFiles.get(file.name);
        this.unresolvedMods.push({
          file,
          slug: undefined,
          annotation: transientError ?? {
            error: {
              status: 404,
              message: notFoundMessage(canTryCurseforge)
            }
          }
        });
      }
      return false;
    } catch (error: any) {
      console.error(`Error processing file ${file.name}:`, error);
      this.unresolvedMods.push({
        file,
        slug: undefined,
        annotation: {
          error: { status: 0, message: error.message || 'Unknown error' }
        }
      });
      return false;
    }
  }

  /**
   * Attempts to process the file using Modrinth API
   * @param fileHash The hash of the file
   * @param file The file to process
   * @param mcVersion The selected minecraft version
   * @private
   */
  private async tryModrinth(
    fileHash: string,
    file: File,
    mcVersion: MinecraftVersion
  ): Promise<boolean> {
    const versionData = await this.loadVersionData(fileHash, file);
    if (!versionData) return false;

    // Fetch project data first to determine project type and loader requirements
    const projectData = await this.loadProjectData(
      versionData.project_id,
      file,
      versionData
    );
    if (!projectData) return false;

    // Only filter by mod loader for mods and modpacks; resource packs/shaders don't use mod loaders
    const validLoaders = [ProjectType.Mod, ProjectType.ModPack].includes(
      projectData.project_type
    )
      ? this.getValidLoaders()
      : [];

    const versionsData = await this.loadVersionsData(
      versionData.project_id,
      mcVersion.version,
      validLoaders,
      file
    );

    if (versionsData == null || versionsData.length == 0) {
      if (versionsData != null) {
        this.unavailableMods.push({
          file,
          project_url: projectData.slug,
          project: projectData
        });
      }
      return false;
    }

    this.addToAvailableMods(projectData, versionsData, versionData, file);
    return true;
  }

  /**
   * Attempts to process the file using Curseforge API (fingerprint lookup)
   * @param fileBuffer The file buffer
   * @param file The file to process
   * @param mcVersion The selected minecraft version
   * @private
   */
  private async tryCurseforge(
    fileBuffer: ArrayBuffer,
    file: File,
    mcVersion: MinecraftVersion
  ): Promise<boolean> {
    const curseforgeFile = await firstValueFrom(
      this.curseforge.getFileFromBuffer(fileBuffer)
    );

    if (this.curseforge.isAnnotatedError(curseforgeFile)) {
      return false;
    }

    return this.tryCurseforgeFile(curseforgeFile, file, mcVersion);
  }

  /**
   * Processes a file whose CurseForge file is already known (loader and
   * version checks, target files, changelog, adds it to the results).
   * @param curseforgeFile The resolved CurseForge file
   * @param file The file to process
   * @param mcVersion The selected minecraft version
   * @private
   */
  private async tryCurseforgeFile(
    curseforgeFile: CurseforgeFile,
    file: File,
    mcVersion: MinecraftVersion
  ): Promise<boolean> {
    const candidate = await this.resolveCurseforgeCandidate(
      curseforgeFile,
      mcVersion
    );
    if (candidate.kind === 'none') return false;
    const mod = candidate.mod;

    if (candidate.kind === 'invalidLoader') {
      this.recordFallback(file, {
        source: 'curseforge',
        mod,
        installed: curseforgeFile
      });
      if (
        this.invalidLoaderMods.some((m) => m.file == file) ||
        this.unavailableMods.some((m) => m.file == file)
      ) {
        return false;
      }
      this.removePreviousErrors(file);
      const project =
        this.interoperability.convertCurseforgeToModrinthProject(mod);
      this.invalidLoaderMods.push({
        file,
        project_url: project.project_url,
        project: project
      });
      return false;
    }

    if (candidate.kind === 'unavailable') {
      if (this.unavailableMods.some((m) => m.file == file)) {
        return false;
      }
      this.removePreviousErrors(file);
      const project =
        this.interoperability.convertCurseforgeToModrinthProject(mod);
      this.unavailableMods.push({
        file,
        project_url: project.project_url,
        project: project
      });
      return false;
    }
    const targetFiles = candidate.targetFiles;

    // Get the changelog for the first file
    const changelog = await firstValueFrom(
      this.curseforge.getModFileChangelog(mod.id, targetFiles[0].id)
    );

    this.removePreviousErrors(file);

    // Convert Curseforge data to Modrinth format and add to available mods
    const modrinthProject =
      this.interoperability.convertCurseforgeToModrinthProject(mod);
    const modrinthVersions =
      this.interoperability.convertCurseforgeToModrinthVersions(
        targetFiles,
        mod.authors?.[0]?.name
      );
    const modrinthVersion =
      this.interoperability.convertCurseforgeToModrinthVersion(
        curseforgeFile,
        mod.authors?.[0]?.name
      );

    if (!this.curseforge.isAnnotatedError(changelog)) {
      modrinthVersions[0].changelog = changelog;
    }

    // Curseforge projects carry made-up side defaults: classify by file tags
    this.addToAvailableMods(
      modrinthProject,
      modrinthVersions,
      modrinthVersion,
      file,
      classifyEnvironment({
        projectType: modrinthProject.project_type,
        cfGameVersions: curseforgeFile.gameVersions
      })
    );
    return true;
  }

  /**
   * Looks up a CurseForge mod and its files for the selected loader and
   * Minecraft version. No results are recorded; callers decide what to do.
   * @param curseforgeFile A known file of the mod
   * @param mcVersion The selected minecraft version
   * @private
   */
  private async resolveCurseforgeCandidate(
    curseforgeFile: CurseforgeFile,
    mcVersion: MinecraftVersion
  ): Promise<CurseforgeCandidate> {
    const mod = await firstValueFrom(
      this.curseforge.getMod(curseforgeFile.modId)
    );
    if (this.curseforge.isAnnotatedError(mod)) return { kind: 'none' };

    const validLoaders = this.getValidLoaders();
    const loaderIndexes = filterIndexesByLoader(
      mod.latestFilesIndexes,
      (modLoader) => {
        const loader =
          this.interoperability.convertCurseforgeLoaderToModrinthLoader(
            modLoader
          );
        return loader !== null && validLoaders.includes(loader);
      }
    );
    if (loaderIndexes.length == 0) return { kind: 'invalidLoader', mod };

    const versionIndexes = filterIndexesByVersion(
      loaderIndexes,
      mcVersion.version
    );
    if (versionIndexes.length == 0) return { kind: 'unavailable', mod };

    const targetFiles = await this.fetchCurseforgeFiles(versionIndexes);
    if (targetFiles.length == 0) return { kind: 'none' };
    return { kind: 'ok', mod, targetFiles };
  }

  /** Loads the CurseForge files of the given indexes, skipping failures. */
  private async fetchCurseforgeFiles(
    indexes: ModFileIndex[]
  ): Promise<CurseforgeFile[]> {
    const files = await Promise.all(
      indexes.map((index) =>
        firstValueFrom(this.curseforge.getFileFromIndex(index.fileId))
      )
    );
    return files.filter(
      (f): f is CurseforgeFile =>
        f != null && !this.curseforge.isAnnotatedError(f)
    );
  }

  private recordFallback(file: File, candidate: FallbackCandidate) {
    const list = this.fallbackCandidates.get(file) ?? [];
    list.push(candidate);
    this.fallbackCandidates.set(file, list);
  }

  /**
   * Last resort for a mod without a build for the selected loader: looks for
   * builds of the selected MC version on another loader and shows them as a
   * card marked with that loader. Returns false when none exists.
   */
  private async tryOtherLoader(
    file: File,
    mcVersion: MinecraftVersion
  ): Promise<boolean> {
    for (const candidate of this.fallbackCandidates.get(file) ?? []) {
      const build =
        candidate.source === 'modrinth'
          ? await this.findModrinthOtherLoader(candidate, file, mcVersion)
          : await this.findCurseforgeOtherLoader(candidate, mcVersion);
      if (!build) continue;
      this.removePreviousErrors(file);
      if (!this.availableMods.some((m) => m.project.id === build.project.id)) {
        this.availableMods.push({
          versions: this.annotateVersionStatus(
            build.installed,
            build.versions as ExtendedVersion[],
            mcVersion.version
          ),
          project: build.project,
          isDependency: false,
          originalFile: file,
          environment: build.environment,
          site: build.site,
          otherLoader: build.loader,
          note: dependencyNote(build.project.id) ?? undefined,
          loaderNote: describeOtherLoader(
            build.loader,
            mcVersion.version,
            this.loader
          )
        });
      }
      return true;
    }
    return false;
  }

  private async findModrinthOtherLoader(
    candidate: Extract<FallbackCandidate, { source: 'modrinth' }>,
    file: File,
    mcVersion: MinecraftVersion
  ): Promise<OtherLoaderBuild | null> {
    const versions = await this.loadVersionsData(
      candidate.project.id,
      mcVersion.version,
      fallbackLoaders(this.loader),
      file
    );
    const pick = versions
      ? pickFallbackBuilds(
          this.loader,
          mcVersion.version,
          versions,
          (v) => v.loaders,
          (v) => v.game_versions
        )
      : null;
    if (!pick) return null;
    return {
      project: candidate.project,
      versions: pick.items,
      installed: candidate.installed,
      loader: pick.loader,
      environment: classifyEnvironment({
        projectType: candidate.project.project_type,
        modrinthServerSide: candidate.project.server_side
      })
    };
  }

  private async findCurseforgeOtherLoader(
    candidate: Extract<FallbackCandidate, { source: 'curseforge' }>,
    mcVersion: MinecraftVersion
  ): Promise<OtherLoaderBuild | null> {
    const { mod, installed } = candidate;
    const pick = pickFallbackBuilds(
      this.loader,
      mcVersion.version,
      mod.latestFilesIndexes,
      (index) => {
        const loader =
          this.interoperability.convertCurseforgeLoaderToModrinthLoader(
            index.modLoader
          );
        return loader ? [loader.toLowerCase()] : [];
      },
      (index) => [index.gameVersion]
    );
    if (!pick) return null;
    const files = await this.fetchCurseforgeFiles(pick.items);
    if (files.length == 0) return null;
    const project =
      this.interoperability.convertCurseforgeToModrinthProject(mod);
    return {
      project,
      versions: this.interoperability.convertCurseforgeToModrinthVersions(
        files,
        mod.authors?.[0]?.name
      ),
      installed: this.interoperability.convertCurseforgeToModrinthVersion(
        installed,
        mod.authors?.[0]?.name
      ),
      loader: pick.loader,
      environment: classifyEnvironment({
        projectType: project.project_type,
        cfGameVersions: installed.gameVersions
      }),
      site: 'curseforge'
    };
  }

  /**
   * For a mod that was just found on Modrinth: looks up the same mod on
   * CurseForge (exact match: known CF file or fingerprint) and, if both sites
   * have a file, stores the CurseForge files on the card and defaults to the
   * newer site. Never throws; failures leave the Modrinth result untouched.
   * @private
   */
  private async attachCurseforgeAlternative(
    file: File,
    mcVersion: MinecraftVersion,
    fileBuffer: ArrayBuffer | null,
    cfFile?: CurseforgeFile
  ): Promise<void> {
    if (!this.curseforgeSupport || (fileBuffer == null && cfFile == null)) {
      return;
    }
    const mod = this.availableMods.find((m) => m.originalFile === file);
    if (!mod || mod.loaderNote) return;
    try {
      const installed =
        cfFile ??
        (await firstValueFrom(this.curseforge.getFileFromBuffer(fileBuffer!)));
      if (this.curseforge.isAnnotatedError(installed)) return;
      const candidate = await this.resolveCurseforgeCandidate(
        installed,
        mcVersion
      );
      if (candidate.kind !== 'ok') return;

      const downloadable = candidate.targetFiles
        .filter((f) => !!f.downloadUrl)
        .sort((a, b) => +new Date(b.fileDate) - +new Date(a.fileDate));
      const comparison = compareSites(
        newestTimestamp(mod.versions.map((v) => v.date_published)),
        newestTimestamp(downloadable.map((f) => f.fileDate))
      );
      if (!comparison) return;

      const versions =
        this.interoperability.convertCurseforgeToModrinthVersions(
          downloadable,
          candidate.mod.authors?.[0]?.name
        );
      // Changelog is loaded by the card when opened (saves a CF call per mod)
      mod.alternative = {
        site: 'curseforge',
        versions: this.annotateVersionStatus(
          this.interoperability.convertCurseforgeToModrinthVersion(
            installed,
            candidate.mod.authors?.[0]?.name
          ),
          versions as ExtendedVersion[],
          mcVersion.version
        )
      };
      mod.site = 'modrinth';
      mod.siteBadge = describeComparison(comparison);
      if (comparison.defaultSite === 'curseforge') {
        Object.assign(mod, swapSite(mod));
      }
    } catch (error) {
      console.warn(`CurseForge comparison failed for ${file.name}`, error);
    }
  }

  /**
   * Attempts to process the file using GitHub API
   * @param file The file to process
   * @param mcVersion The selected minecraft version
   * @private
   */
  private async tryGitHub(
    file: File,
    mcVersion: MinecraftVersion
  ): Promise<boolean> {
    const modInfo = await firstValueFrom(
      this.github.getModInfoForFile(
        file.name,
        this.loader,
        mcVersion.version,
        this.modrinth
      )
    );

    if (!modInfo) {
      return false;
    }

    this.removePreviousErrors(file);

    // Convert GitHub data to Modrinth format using interoperability service
    const modrinthProject =
      this.interoperability.convertGitHubToModrinthProject(modInfo);
    const modrinthVersions =
      this.interoperability.convertGitHubToModrinthVersions(
        modInfo.versions,
        modInfo.project.id,
        mcVersion.version,
        modInfo.config.owner
      );

    // Set the correct loaders for the versions
    modrinthVersions.forEach(
      (version) => (version.loaders = modInfo.project.loaders)
    );

    // Create a mock installed version for comparison
    const installedVersion = this.interoperability.createGitHubInstalledVersion(
      file.name,
      modInfo.project.id
    );

    // Only a side the repo config states explicitly counts
    this.addToAvailableMods(
      modrinthProject,
      modrinthVersions,
      installedVersion,
      file,
      classifyEnvironment({
        projectType: modrinthProject.project_type,
        modrinthServerSide: modInfo.config.server
      })
    );
    return true;
  }

  /**
   * Loads version data from the modrinth API
   * @param fileHash The hash of the file
   * @param file The file to process
   * @private
   */
  private async loadVersionData(fileHash: string, file: File) {
    const versionData = await firstValueFrom(
      this.modrinth.getVersionFromHash(fileHash)
    );
    if (this.modrinth.isAnnotatedError(versionData)) {
      await this.handleAnnotatedErrorSilent(versionData, file);
      return null;
    }
    this.installedVersions.set(file, versionData);
    return versionData;
  }

  /**
   * Loads project data from the modrinth API
   * @param projectId The id of the project
   * @param file The file to process
   * @private
   */
  private async loadProjectData(
    projectId: string,
    file: File,
    installed: ModrinthVersion
  ) {
    const projectData = await firstValueFrom(
      this.modrinth.getProject(projectId)
    );
    if (this.modrinth.isAnnotatedError(projectData)) {
      await this.handleAnnotatedErrorSilent(projectData, file, projectId);
      return null;
    }

    if (
      [ProjectType.Mod, ProjectType.ModPack].includes(
        projectData.project_type
      ) &&
      !this.isLoaderCompatible(projectData.loaders)
    ) {
      this.invalidLoaderMods.push({
        file,
        project_url: projectData.project_url,
        project: projectData
      });
      this.recordFallback(file, {
        source: 'modrinth',
        project: projectData,
        installed
      });
      return null;
    }
    return projectData;
  }

  /**
   * Loads versions data from the modrinth API
   * @param projectId The id of the project
   * @param version The version of the project
   * @param validLoaders The valid loaders for the project
   * @param file The file to process
   * @private
   */
  private async loadVersionsData(
    projectId: string,
    version: string,
    validLoaders: string[],
    file: File
  ) {
    const targetVersionData = await firstValueFrom(
      this.modrinth.getVersionsFromId(projectId, version, validLoaders)
    );
    if (this.modrinth.isAnnotatedError(targetVersionData)) {
      await this.handleAnnotatedErrorSilent(targetVersionData, file);
      return null;
    }
    if (!Array.isArray(targetVersionData)) {
      await this.handleAnnotatedErrorSilent(
        { error: { message: 'Invalid versions response', status: 500 } },
        file
      );
      return null;
    }
    return targetVersionData;
  }

  /**
   * Adds a project to the availableMods list
   * @param projectData The project data
   * @param versionsData The versions data
   * @param versionData The version data
   * @param original_file The original file that was processed (optional)
   * @param environment Client/server classification. Defaults to the one of
   * the (real Modrinth) project; pass it for converted Curseforge/GitHub projects.
   * @private
   */
  private addToAvailableMods(
    projectData: ModrinthProject,
    versionsData: ModrinthVersion[],
    versionData: ModrinthVersion,
    original_file?: File,
    environment: Environment = classifyEnvironment({
      projectType: projectData.project_type,
      modrinthServerSide: projectData.server_side
    })
  ) {
    const annotatedVersions = this.annotateVersionStatus(
      versionData,
      versionsData as ExtendedVersion[],
      this.mcVersions.find((v) => v.selected)!.version
    );
    const existing = this.availableMods.find(
      (mod) => mod.project.id === projectData.id
    );
    const entry: Mod = {
      versions: annotatedVersions,
      project: projectData,
      isDependency: false,
      originalFile: original_file,
      environment
    };
    if (!existing) {
      this.availableMods.push(entry);
      this.refineEnvironment(entry);
    } else if (existing.isDependency && !existing.otherLoader) {
      // A later scan (skipped items) found a mod that an earlier run pulled in as a dependency
      Object.assign(existing, entry);
      this.refineEnvironment(existing);
    }
    if (original_file) {
      this.transientErrorFiles.delete(original_file.name);
    }
  }

  /**
   * Removes previous errors for a file
   * @param file The file to remove errors for
   */
  private removePreviousErrors(file: File) {
    this.unresolvedMods = this.unresolvedMods.filter((um) => um.file != file);
    this.invalidLoaderMods = this.invalidLoaderMods.filter(
      (im) => im.file != file
    );
    this.unavailableMods = this.unavailableMods.filter((um) => um.file != file);
    this.transientErrorFiles.delete(file.name);
  }

  /**
   * Checks if the selected loader is compatible with the project
   * @param loaders The loaders of the project
   * @private
   */
  private isLoaderCompatible(loaders: string[]): boolean {
    return this.getValidLoaders().some((l) =>
      loaders.includes(l.toLowerCase())
    );
  }

  /**
   * Returns the valid loaders for the selected loader
   * @private
   */
  private getValidLoaders(): Loader[] {
    return compatibleLoaders(this.loader, this.selectedMcVersion);
  }

  /**
   * Compares two Minecraft version strings numerically
   * @returns 1 if v1 > v2, -1 if v1 < v2, 0 if v1 === v2
   */
  private compareMCVersions(v1: string, v2: string): number {
    if (v1 === v2) return 0;
    const p1 = v1.split('.').map((x) => parseInt(x, 10) || 0);
    const p2 = v2.split('.').map((x) => parseInt(x, 10) || 0);
    const len = Math.max(p1.length, p2.length);
    for (let i = 0; i < len; i++) {
      const n1 = p1[i] ?? 0;
      const n2 = p2[i] ?? 0;
      if (n1 > n2) return 1;
      if (n1 < n2) return -1;
    }
    // If numeric parts are identical, release versions are considered newer than pre-release/snapshot
    const isPre1 = /[-_](pre|rc|snapshot|alpha|beta)/i.test(v1);
    const isPre2 = /[-_](pre|rc|snapshot|alpha|beta)/i.test(v2);
    if (isPre1 && !isPre2) return -1;
    if (!isPre1 && isPre2) return 1;
    return 0;
  }

  /**
   * Compares two mod version strings by extracting numeric segments (e.g. "3.9.7", "0.161.2")
   * @returns 1 if v1 > v2, -1 if v1 < v2, 0 if equal/inconclusive
   * @private
   */
  private compareModVersions(v1?: string, v2?: string): number {
    if (!v1 || !v2) return 0;
    if (v1 === v2) return 0;

    const clean = (s: string) => {
      let str = s.split('+')[0]; // e.g. "3.9.7+26.3-fabric" -> "3.9.7"
      str = str.replace(/^(mc)?\d+(\.\d+)+[-_]/i, ''); // strip mc version prefix like "mc26.3-"
      str = str.replace(/^v/i, '');
      const match = str.match(/\d+(\.\d+)*/);
      return match ? match[0].split('.').map((x) => parseInt(x, 10)) : [];
    };

    const p1 = clean(v1);
    const p2 = clean(v2);

    const len = Math.max(p1.length, p2.length);
    for (let i = 0; i < len; i++) {
      const n1 = p1[i] ?? 0;
      const n2 = p2[i] ?? 0;
      if (n1 > n2) return 1;
      if (n1 < n2) return -1;
    }
    return 0;
  }

  /**
   * Annotates the versions with their status
   * @param installedVersion The installed version
   * @param targetVersions The target versions
   * @param targetedMcVersion The targeted minecraft version
   * @private
   */
  private annotateVersionStatus(
    installedVersion: any | null,
    targetVersions: ExtendedVersion[],
    targetedMcVersion: string
  ): ExtendedVersion[] {
    if (!installedVersion) {
      return targetVersions.map((version, index) => {
        version.selected = index === 0;
        version.versionStatus = VersionStatus.Unspecified;
        return version;
      });
    }

    const installedMcVersions: string[] = installedVersion.game_versions ?? [];
    const alreadySupportsTarget =
      installedMcVersions.includes(targetedMcVersion);

    // Find the highest Minecraft version supported by the installed file
    const maxInstalledMcVersion = installedMcVersions.reduce<string | null>(
      (highest, current) => {
        if (!highest) return current;
        return this.compareMCVersions(current, highest) > 0 ? current : highest;
      },
      null
    );

    const isMcUpgrade =
      !alreadySupportsTarget &&
      maxInstalledMcVersion != null &&
      this.compareMCVersions(targetedMcVersion, maxInstalledMcVersion) > 0;

    const isMcDowngrade =
      !alreadySupportsTarget &&
      maxInstalledMcVersion != null &&
      this.compareMCVersions(targetedMcVersion, maxInstalledMcVersion) < 0;

    return targetVersions.map((version, index) => {
      version.selected = index === 0;

      // Exact version / file ID match
      if (
        version.id === installedVersion.id ||
        version.id === installedVersion.versionId
      ) {
        version.versionStatus = VersionStatus.Installed;
        return version;
      }

      // Minecraft version bump (e.g. installed on 26.2, target is 26.3)
      if (isMcUpgrade) {
        if (index === 0) {
          // The primary/recommended version for the new Minecraft version is an update
          version.versionStatus = VersionStatus.Updated;
        } else {
          const modComparison = this.compareModVersions(
            version.version_number,
            installedVersion.version_number
          );
          // If the mod version is greater or equal to installed, it's an update for the new MC version
          version.versionStatus =
            modComparison >= 0 ? VersionStatus.Updated : VersionStatus.Outdated;
        }
        return version;
      }

      // Minecraft version downgrade
      if (isMcDowngrade) {
        version.versionStatus = VersionStatus.Outdated;
        return version;
      }

      // Same Minecraft version: compare mod version first, then fallback to publication date
      const modComparison = this.compareModVersions(
        version.version_number,
        installedVersion.version_number
      );

      if (modComparison > 0) {
        version.versionStatus = VersionStatus.Updated;
      } else if (modComparison < 0) {
        version.versionStatus = VersionStatus.Outdated;
      } else {
        const targetDate = new Date(version.date_published).getTime();
        const installedDate = new Date(
          installedVersion.date_published
        ).getTime();

        if (targetDate > installedDate) {
          version.versionStatus = VersionStatus.Updated;
        } else if (targetDate < installedDate) {
          version.versionStatus = VersionStatus.Outdated;
        } else {
          version.versionStatus = VersionStatus.Installed;
        }
      }
      return version;
    });
  }

  /**
   * Handles annotated errors
   * @param errorData The error data
   * @param file The file that caused the error
   * @param slug The slug of the project
   * @private
   */
  private async handleAnnotatedError(
    errorData: any,
    file: File,
    slug?: string
  ) {
    if (errorData.error.status === 410) {
      await Swal.fire({
        position: 'top-end',
        icon: 'error',
        title: 'API Deprecated',
        text: 'The Modrinth API has been deprecated. Please notify the maintainer on GitHub.',
        showConfirmButton: false,
        timer: 3000,
        backdrop: 'rgba(0, 0, 0, 0.0)'
      });
    } else if (errorData.error.status !== 404) {
      this.handleRequestError(file, errorData);
    }
    if (errorData.error.status !== 0) {
      this.unresolvedMods.push({ file, slug, annotation: errorData });
    }
  }

  /**
   * Handles annotated errors silently (without adding to unresolved mods immediately)
   * Used during API fallback attempts to avoid premature unresolved classification
   * @param errorData The error data
   * @param file The file that caused the error
   * @param slug The slug of the project
   * @private
   */
  private async handleAnnotatedErrorSilent(
    errorData: any,
    file: File,
    slug?: string
  ) {
    if (errorData.error.status === 410) {
      await Swal.fire({
        position: 'top-end',
        icon: 'error',
        title: 'API Deprecated',
        text: 'The Modrinth API has been deprecated. Please notify the maintainer on GitHub.',
        showConfirmButton: false,
        timer: 3000,
        backdrop: 'rgba(0, 0, 0, 0.0)'
      });
    } else if (errorData.error.status !== 404) {
      this.handleRequestError(file, errorData);
    }
    // Note: We don't add to unresolvedMods here - that's handled by the caller after all APIs are tried
  }

  /**
   * Runs the mod processing on the files uploaded by the user
   * @returns [anyToProcess, finished$, percent$] where anyToProcess is a boolean indicating if there are files to process,
   * finished$ is an observable that emits when the processing is finished, and percent$ is an observable that emits the progress percentage
   */
  async updateMods(): Promise<
    [boolean, Observable<boolean>, Observable<number>]
  > {
    this.dependencyInput.remember(this.files); // the dependency map reads them later
    this.filterProcessed(); // Remove already processed files
    this.transientErrorFiles.clear();
    let mcVersion: MinecraftVersion = this.mcVersions.find((v) => v.selected)!; // Get the selected version

    // CurseForge packs (manifest.json or pack .zip) are handled apart from Modrinth ones
    const curseforgePacks = await this.findCurseforgePacks();
    const packFiles = new Set(curseforgePacks.map((pack) => pack.file));

    // Process modpack manifests (.json). Manifests get all their mods updated, .mrpacks are updated as one.
    const modpackFiles = this.files
      .filter(isJsonManifest)
      .filter((file) => !packFiles.has(file));
    const modHashes: ModpackHashItem[] =
      await this.processCurseforgePacks(curseforgePacks);

    for (const modpackFile of modpackFiles) {
      try {
        const fileBuffer = await this.readFileAsArrayBuffer(modpackFile);
        if (!fileBuffer) {
          this.unresolvedMods.push({
            file: modpackFile,
            slug: undefined,
            annotation: {
              error: { status: 0, message: 'Could not read modpack file' }
            }
          });
          continue;
        }

        const isJson =
          modpackFile.type === 'application/json' ||
          modpackFile.name.endsWith('.json');
        const metadata = await this.modrinth.parseMrpack(fileBuffer, isJson);
        if (!metadata || this.modrinth.isAnnotatedError(metadata)) {
          this.unresolvedMods.push({
            file: modpackFile,
            slug: undefined,
            annotation: {
              error: { status: 0, message: 'Could not parse modpack metadata' }
            }
          });
          continue;
        }

        const modpack = metadata as Modpack;
        modHashes.push(
          ...modpack.files.map((mod) => ({
            hash: mod.hashes['sha1'],
            name: mod.name || mod.path.split('/').pop() || 'Unknown mod',
            modpackFile: modpack.name ?? modpackFile.name
          }))
        );
        this.processedFilesNames.push(modpackFile.name);
      } catch (error) {
        console.error(
          `Error processing modpack file ${modpackFile.name}:`,
          error
        );
        this.unresolvedMods.push({
          file: modpackFile,
          slug: undefined,
          annotation: {
            error: { status: 0, message: 'Error processing modpack file' }
          }
        });
      }
    }

    // Filter out processed modpack files
    this.toProcess = [
      ...new Set(
        this.files.filter(
          (file) => !isJsonManifest(file) && !packFiles.has(file)
        )
      )
    ];

    const anyToProcess = this.toProcess.length > 0 || modHashes.length > 0;
    if (!anyToProcess) {
      if (curseforgePacks.length > 0) {
        // Keep mode already put its results in the lists: drop the pack files
        this.filesService.setFiles(
          this.files.filter(
            (file) => this.processedFilesNames.indexOf(file.name) === -1
          )
        );
      }
      return [anyToProcess, of(true), of(1)];
    }

    // Items over the cap wait in the skipped list instead of being dropped
    const split = splitByCap(this.toProcess, modHashes, this.itemCap);
    const skippedCount = split.skippedFiles.length + split.skippedHashes.length;
    if (skippedCount > 0) {
      const message = skippedMessage(skippedCount);
      console.log(message);
      Swal.fire({
        position: 'top-end',
        icon: 'warning',
        title: message,
        showConfirmButton: false,
        timer: 3000,
        backdrop: `rgba(0, 0, 0, 0.0)`
      });
      this.skipped.add(split.skippedFiles, split.skippedHashes);
    }
    this.toProcess = split.files;

    const [finalResult$, percent$] = this.processItems(
      split.files,
      split.hashes,
      mcVersion
    );
    return [anyToProcess, finalResult$, percent$];
  }

  /**
   * Looks the given files and pack hash items up in chunks.
   * @returns [finished$, percent$] - finished$ emits once all chunks are done
   * and takes the processed files out of the files list.
   */
  private processItems(
    files: File[],
    modHashes: ModpackHashItem[],
    mcVersion: MinecraftVersion
  ): [Observable<boolean>, Observable<number>] {
    // Set chunk size and initialize counters
    const CHUNK_SIZE = 30;
    let processedCounter = 0;
    const totalToProcess = files.length + modHashes.length;
    const percent$ = new Subject<number>();

    // Helper function to process a chunk of items (files or hashes)
    const processChunk = (
      items: Array<File | (typeof modHashes)[0]>
    ): Observable<any> => {
      const chunkObservables = items.map((item) => {
        if ('hash' in item) {
          // Process hash from modpack
          return from(
            this.processFile(
              new File([], `[${item.modpackFile}] ${item.name}`),
              mcVersion,
              item.hash,
              item.cfFile,
              item.cfFile
                ? originalFromCurseforgeFile(item.cfFile)
                : { fileName: item.name }
            )
          ).pipe(
            catchError(() => of(false)),
            tap(() => processedCounter++),
            finalize(() => {
              const percent = processedCounter / totalToProcess;
              percent$.next(percent);
            })
          );
        } else {
          // Process regular file
          return from(this.processFile(item, mcVersion)).pipe(
            catchError(() => of(false)),
            tap(() => processedCounter++),
            finalize(() => {
              const percent = processedCounter / totalToProcess;
              percent$.next(percent);
              if (!this.transientErrorFiles.has(item.name)) {
                this.processedFilesNames.push(item.name);
              }
            })
          );
        }
      });
      return forkJoin(chunkObservables);
    };

    // Combine files and hashes into a single array for processing
    const allItems = [...files, ...modHashes];

    // Create batches of items to process in chunks
    const chunkedObservables = Array.from(
      { length: Math.ceil(allItems.length / CHUNK_SIZE) },
      (_, i) =>
        processChunk(allItems.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE))
    );

    const finalResult$ = from(chunkedObservables).pipe(
      concatMap((chunkObservable) => chunkObservable),
      last(),
      map(() => true),
      tap(() => {
        percent$.next(1);
        percent$.complete();
        this.filesService.setFiles(
          this.files.filter(
            (file) =>
              this.processedFilesNames.indexOf(file.name) === -1 &&
              !this.skipped.has(file)
          )
        );
        this.toProcess = [];
      })
    );

    return [finalResult$, percent$];
  }

  /**
   * Finds the dropped files that are CurseForge packs, by their manifest
   * content (a bare manifest.json or a zip with manifest.json at its root).
   * @private
   */
  private async findCurseforgePacks(): Promise<
    { file: File; manifest: CurseforgeManifest }[]
  > {
    const packs: { file: File; manifest: CurseforgeManifest }[] = [];
    const candidates = this.files.filter(
      (file) => isJsonManifest(file) || file.name.endsWith('.zip')
    );
    for (const file of candidates) {
      const buffer = await this.readFileAsArrayBuffer(file).catch(() => null);
      if (!buffer) continue;
      const manifest = await readCurseforgeManifest(
        buffer,
        isJsonManifest(file)
      );
      if (manifest) packs.push({ file, manifest });
    }
    return packs;
  }

  /**
   * Resolves CurseForge packs for the selected pack mode. Keep mode fills the
   * result lists directly; update mode returns hashes for the normal updater.
   * @private
   */
  private async processCurseforgePacks(
    packs: { file: File; manifest: CurseforgeManifest }[]
  ): Promise<(PackHashItem & { modpackFile: string })[]> {
    const hashes: (PackHashItem & { modpackFile: string })[] = [];
    for (const { file, manifest } of packs) {
      try {
        const outcome = await this.curseforgePacks.processPack(
          manifest,
          this.packMode
        );
        outcome.kept.forEach((kept) => this.addKeptPackMod(kept));
        outcome.manual.forEach((m) => this.addManualDownload(m));
        outcome.failures.forEach((failure) =>
          this.unresolvedMods.push({
            file: new File([], `[${manifest.name}] file ${failure.fileID}`),
            slug: undefined,
            annotation: failure.error
          })
        );
        hashes.push(
          ...outcome.hashes.map((h) => ({ ...h, modpackFile: manifest.name }))
        );
        this.processedFilesNames.push(file.name);
      } catch (error) {
        console.error(`Error processing CurseForge pack ${file.name}:`, error);
        this.unresolvedMods.push({
          file,
          slug: undefined,
          annotation: {
            error: { status: 0, message: 'Error processing CurseForge pack' }
          }
        });
      }
    }
    return hashes;
  }

  /** Adds a pack file with its exact pack version to the results. */
  private addKeptPackMod(kept: KeptPackMod) {
    if (this.availableMods.some((mod) => mod.project.id === kept.project.id)) {
      return;
    }
    const version: ExtendedVersion = {
      ...kept.version,
      versionStatus: VersionStatus.Unspecified,
      selected: true
    };
    const entry: Mod = {
      versions: [version],
      project: kept.project,
      isDependency: false,
      environment: kept.environment,
      original: kept.original
    };
    this.availableMods.push(entry);
    this.refineEnvironment(entry);
  }

  /**
   * Background: asks the CurseForge page for the environment of a CurseForge
   * mod that is still unclassified, then moves it to the right section.
   */
  private refineEnvironment(mod: Mod) {
    if (!needsEnvironmentScrape(mod)) return;
    void this.cfEnvironment
      .lookup(mod.project.id, mod.project.project_url)
      .then((environment) => {
        if (environment) mod.environment = environment;
      });
  }

  /** Lists a pack file that has to be downloaded by hand. */
  private addManualDownload(manual: ManualPackFile) {
    this.manualDownloads.push({
      file: new File([], manual.fileName),
      project_url: manual.project.project_url,
      project: manual.project
    });
  }

  /**
   * Helper method to read file as ArrayBuffer
   * @param file The file to read
   * @private
   */
  private readFileAsArrayBuffer(file: File): Promise<ArrayBuffer | null> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result as ArrayBuffer);
      reader.onerror = () =>
        reject(new Error(`Error reading file ${file.name}`));
      reader.readAsArrayBuffer(file);
    });
  }

  /**
   * Orchestrates the entire update process, including file processing and dependency fetching.
   */
  async startUpdateMods() {
    this.loading = true;
    this.loadingPercent = 0;

    try {
      const [anyToProcess, initialFinished$, initialPercent$] =
        await this.updateMods();
      if (!anyToProcess) {
        this.loading = false;
        return;
      }
      this.runPipeline(initialFinished$, initialPercent$);
    } catch (err) {
      console.error('Error starting mod update process:', err);
      this.loading = false;
      this.percentSubscription?.unsubscribe();
    }
  }

  /**
   * "Scan these": runs the items skipped for the rate limit (at most the cap;
   * the rest stay skipped). Results are added to the existing sections.
   */
  async scanSkipped() {
    if (this.loading || this.skipped.size === 0) return;
    this.loading = true;
    this.loadingPercent = 0;
    try {
      const mcVersion = this.mcVersions.find((v) => v.selected)!;
      const batch = this.skipped.take(this.itemCap);
      // Keep the files in the list so a failed lookup can be retried later
      this.filesService.setFiles([...new Set([...this.files, ...batch.files])]);
      this.toProcess = batch.files;
      const [finished$, percent$] = this.processItems(
        batch.files,
        batch.hashes,
        mcVersion
      );
      this.runPipeline(finished$, percent$);
    } catch (err) {
      console.error('Error scanning skipped items:', err);
      this.loading = false;
      this.percentSubscription?.unsubscribe();
    }
  }

  /** Runs the file lookups, then the dependency passes, driving the progress bar. */
  private runPipeline(
    initialFinished$: Observable<boolean>,
    initialPercent$: Observable<number>
  ) {
    this.finishedSubscription?.unsubscribe();
    this.percentSubscription?.unsubscribe();

    // Allocate 85% of progress bar to primary file processing and 15% to dependency processing
    // Guarantees progress weights are strictly within [0, 1] regardless of file count
    const fileProcessingWeight = 0.85;
    const dependencyProcessingWeight = 0.15;

    // Initial File Processing
    this.percentSubscription = initialPercent$.subscribe((percent) => {
      this.loadingPercent = Math.min(
        1,
        Math.max(0, percent * fileProcessingWeight)
      );
    });

    this.finishedSubscription = initialFinished$
      .pipe(
        // Dependency Processing
        concatMap(() => {
          const mcVersion: MinecraftVersion = this.mcVersions.find(
            (v) => v.selected
          )!;
          const { progress$, finished$ } = this.processDependencies(mcVersion);

          // Switch from file progress to dependency progress
          this.percentSubscription?.unsubscribe();
          this.percentSubscription = progress$.subscribe((depPercent) => {
            this.loadingPercent = Math.min(
              1,
              Math.max(
                fileProcessingWeight,
                fileProcessingWeight + depPercent * dependencyProcessingWeight
              )
            );
          });

          return finished$.pipe(
            concatMap(() =>
              from(this.processOtherLoaderDependencies(mcVersion))
            ),
            map(() => true)
          );
        }),
        tap(() => {
          // Ensure the bar hits 100% before the delay
          this.loadingPercent = 1;
        }),
        delay(200), // Small delay for UX to show 100%
        catchError((err) => {
          console.error('Error during mod update process:', err);
          return of(true);
        }),
        finalize(() => {
          this.loading = false;
          this.percentSubscription?.unsubscribe();
        })
      )
      .subscribe();
  }

  /**
   * Processes dependencies and returns observables for progress and completion.
   */
  private processDependencies(mcVersion: MinecraftVersion): {
    progress$: Observable<number>;
    finished$: Observable<boolean>;
  } {
    const allDependencies = this.availableMods
      .filter((mod) => !mod.otherLoader)
      .flatMap(
        (mod) =>
          (mod.versions.find((v) => v.selected) || mod.versions[0])
            ?.dependencies || []
      )
      .filter((dep) => dep.dependency_type === 'required' && dep.project_id);

    const existingProjectIds = new Set(
      this.availableMods.map((mod) => mod.project.id)
    );
    const uniqueNewDependencyIds = [
      ...new Set(allDependencies.map((dep) => dep.project_id!))
    ].filter((id) => !existingProjectIds.has(id));

    const progress$ = new Subject<number>();

    if (uniqueNewDependencyIds.length === 0) {
      // No dependencies, so we are done. Emit progress and complete asynchronously.
      setTimeout(() => {
        progress$.next(1);
        progress$.complete();
      }, 0);
      return { progress$: progress$.asObservable(), finished$: of(true) };
    }

    let processedCount = 0;
    const totalDependencies = uniqueNewDependencyIds.length;

    // Bulk-fetch all dependency projects in a single batch request
    const finished$ = from(
      firstValueFrom(this.modrinth.getProjects(uniqueNewDependencyIds))
    ).pipe(
      concatMap((projectsMap) => {
        if (this.modrinth.isAnnotatedError(projectsMap)) {
          return of(true);
        }
        const dependencyObservables = uniqueNewDependencyIds.map(
          (projectId) => {
            const projectData = projectsMap[projectId];
            if (!projectData || this.modrinth.isAnnotatedError(projectData)) {
              processedCount++;
              progress$.next(processedCount / totalDependencies);
              return of(null);
            }
            return from(
              this.processDependencyWithProject(projectData, mcVersion)
            ).pipe(
              catchError((err) => {
                console.error(`Error processing dependency ${projectId}:`, err);
                return of(null);
              }),
              tap(() => {
                processedCount++;
                progress$.next(processedCount / totalDependencies);
              })
            );
          }
        );
        return forkJoin(dependencyObservables);
      }),
      catchError((err) => {
        console.error('Error fetching dependency projects:', err);
        return of(true);
      }),
      map(() => true),
      tap(() => {
        if (!progress$.closed) {
          progress$.next(1);
          progress$.complete();
        }
      })
    );

    return { progress$: progress$.asObservable(), finished$ };
  }

  /**
   * Resolves the required dependencies of other-loader cards on the same
   * loader and exact MC version as the card that needs them. They go into
   * their own list; projects already in the results are skipped.
   */
  private async processOtherLoaderDependencies(
    mcVersion: MinecraftVersion
  ): Promise<void> {
    try {
      const cards = this.availableMods.filter(
        (mod) => mod.otherLoader && !mod.isDependency
      );
      const byLoader = collectDependencyIds(
        cards.map((mod) => ({
          loader: mod.otherLoader!,
          dependencies:
            (mod.versions.find((v) => v.selected) ?? mod.versions[0])
              ?.dependencies ?? []
        })),
        new Set(this.availableMods.map((mod) => mod.project.id))
      );
      for (const [loader, ids] of byLoader) {
        const projects = await firstValueFrom(this.modrinth.getProjects(ids));
        if (this.modrinth.isAnnotatedError(projects)) continue;
        for (const id of ids) {
          if (connectorReplacement(id, this.loader)) {
            if (await this.addForgifiedFabricApi(mcVersion)) continue;
          }
          const project = projects[id];
          if (project && !this.modrinth.isAnnotatedError(project)) {
            await this.addOtherLoaderDependency(project, loader, mcVersion);
          }
        }
      }
    } catch (error) {
      console.error('Error processing other-loader dependencies:', error);
    }
  }

  /**
   * Adds Forgified Fabric API (newest build for the selected loader and MC
   * version) as the stand-in for Fabric API. True when it is in the results
   * afterwards, false when no build exists (caller keeps Fabric API).
   */
  private async addForgifiedFabricApi(
    mcVersion: MinecraftVersion
  ): Promise<boolean> {
    if (
      this.availableMods.some((m) => m.project.id === FORGIFIED_FABRIC_API_ID)
    ) {
      return true;
    }
    const project = await firstValueFrom(
      this.modrinth.getProject(FORGIFIED_FABRIC_API_ID)
    );
    if (this.modrinth.isAnnotatedError(project)) return false;
    const loader = this.loader.toLowerCase();
    const versions = await this.loadVersionsData(
      project.id,
      mcVersion.version,
      [loader],
      new File([], `dependency: ${project.id}`)
    );
    const matching = filterBuilds(
      loader,
      mcVersion.version,
      versions ?? [],
      (v) => v.loaders,
      (v) => v.game_versions
    );
    if (matching.length == 0) return false;
    this.availableMods.push({
      versions: this.annotateVersionStatus(
        null,
        matching as ExtendedVersion[],
        mcVersion.version
      ),
      project,
      isDependency: true,
      otherLoader: loader,
      loaderNote: FORGIFIED_LABEL,
      environment: classifyEnvironment({
        projectType: project.project_type,
        modrinthServerSide: project.server_side
      })
    });
    return true;
  }

  private async addOtherLoaderDependency(
    project: ModrinthProject,
    loader: string,
    mcVersion: MinecraftVersion
  ): Promise<void> {
    const versions = await this.loadVersionsData(
      project.id,
      mcVersion.version,
      [loader],
      new File([], `dependency: ${project.id}`)
    );
    const matching = filterBuilds(
      loader,
      mcVersion.version,
      versions ?? [],
      (v) => v.loaders,
      (v) => v.game_versions
    );
    if (matching.length == 0) return;
    this.availableMods.push({
      versions: this.annotateVersionStatus(
        null,
        matching as ExtendedVersion[],
        mcVersion.version
      ),
      project,
      isDependency: true,
      otherLoader: loader,
      loaderNote: describeOtherLoader(loader, mcVersion.version, this.loader),
      note: dependencyNote(project.id) ?? undefined,
      environment: classifyEnvironment({
        projectType: project.project_type,
        modrinthServerSide: project.server_side
      })
    });
  }

  private async processDependencyWithProject(
    projectData: ModrinthProject,
    mcVersion: MinecraftVersion
  ) {
    try {
      const dummyFile = new File([], `dependency: ${projectData.id}`);

      if (this.availableMods.some((mod) => mod.project.id === projectData.id)) {
        return;
      }

      // Only filter by mod loader for mods and modpacks; resource packs/shaders don't use mod loaders
      const validLoaders = [ProjectType.Mod, ProjectType.ModPack].includes(
        projectData.project_type
      )
        ? this.getValidLoaders()
        : [];

      const versionsData = await this.loadVersionsData(
        projectData.id,
        mcVersion.version,
        validLoaders,
        dummyFile
      );

      if (versionsData && versionsData.length > 0) {
        const annotatedVersions = this.annotateVersionStatus(
          null,
          versionsData as ExtendedVersion[],
          mcVersion.version
        );

        this.availableMods.push({
          versions: annotatedVersions,
          project: projectData,
          isDependency: true,
          environment: classifyEnvironment({
            projectType: projectData.project_type,
            modrinthServerSide: projectData.server_side
          })
        });
      } else if (versionsData?.length === 0) {
        this.unavailableMods.push({
          file: dummyFile,
          project_url: projectData.project_url,
          project: projectData
        });
      }
    } catch (error) {
      console.error(
        `Unexpected error processing dependency ${projectData?.id}:`,
        error
      );
    }
  }

  /**
   * Downloads all mods in the availableMods list
   */
  downloadAll() {
    const files = this.availableMods
      .map((mod) =>
        mod.versions
          .find((version) => version.selected)!
          .files.find((f) => f.primary)!
      )
      .flat();
    this.downloadMultiple(files);
  }

  /**
   * Downloads all (non-dependency) results of one section
   * @param key The section: environment group or other project types
   */
  downloadGroup(key: ResultGroup) {
    const mods = groupByResultGroup(
      this.availableMods.filter((mod) => !mod.isDependency && !mod.otherLoader)
    )[key];
    const files = mods
      .map((mod) => {
        const version = mod.versions.find((v) => v.selected) ?? mod.versions[0];
        return version?.files.find((f) => f.primary) ?? version?.files[0];
      })
      .filter((file): file is NonNullable<typeof file> => !!file);
    this.downloadMultiple(files, `${key}.zip`);
  }

  /** Downloads the mods that were found on another loader (zip). */
  downloadOtherLoader() {
    const files = this.otherLoaderMods
      .map((mod) => {
        const version = mod.versions.find((v) => v.selected) ?? mod.versions[0];
        return version?.files.find((f) => f.primary) ?? version?.files[0];
      })
      .filter((file): file is NonNullable<typeof file> => !!file);
    this.downloadMultiple(files, 'other-loader.zip');
  }

  /**
   * Download all updated mods in the availableMods list
   */
  downloadUpdated() {
    const updatedMods = this.availableMods.filter((mod) =>
      mod.versions.some(
        (version) =>
          version.selected && version.versionStatus == VersionStatus.Updated
      )
    );

    const files = updatedMods.map((mod) =>
      mod.versions
        .find(
          (version) =>
            version.selected && version.versionStatus == VersionStatus.Updated
        )!
        .files.find((f) => f.primary)!
    );

    if (files.length == 0) {
      Swal.fire({
        position: 'top-end',
        icon: 'info',
        title: 'No updated mods',
        showConfirmButton: false,
        timer: 2500,
        backdrop: `rgba(0, 0, 0, 0.0)`
      });
      return;
    }
    this.downloadMultiple(files);
  }

  /**
   * Downloads multiple files from a remote url
   * If there are more than 3 files, it will create a zip file with all the mods
   */
  async downloadMultiple(
    files: { filename: string; url: string }[],
    zipName: string = 'mods.zip'
  ) {
    if (files.length <= 3) {
      for (let file of files) window.open(file.url);
    } else {
      const failedFiles: typeof files = [];
      Swal.fire({
        title: 'Downloading...',
        html: 'Progress: <b>0%</b>',
        allowOutsideClick: false,
        showCancelButton: false,
        showConfirmButton: false,
        didOpen: async () => {
          Swal.showLoading();

          const zip = new JSZip();
          let completed = 0;
          let total = files.length;

          let promises = files.map((file) =>
            fetch(toProxiedUrl(file.url), { redirect: 'follow' })
              .then(async (r) => {
                if (!r.ok) {
                  throw new Error();
                }
                zip.file(file.filename, await r.blob());
                completed++;
                Swal.update({
                  html: `Progress: <b>${Math.round((completed / total) * 100)}%</b>`
                });
                Swal.showLoading();
              })
              .catch(async () => {
                console.error(
                  `Error downloading file ${file.filename}. Retrying with Vercel function.`
                );
                try {
                  // The Vercel function workaround is currently disabled. It was triggering quota limits, which risks
                  // a full deployment pause which is VERY bad.
                  throw new Error();

                  const response = await fetch(
                    `/api/proxy-file?url=${encodeURIComponent(file.url)}`
                  );
                  completed++;
                  Swal.update({
                    html: `Progress: <b>${Math.round((completed / total) * 100)}%</b>`
                  });
                  if (!response.ok) {
                    throw new Error();
                  }
                  zip.file(file.filename, await response.blob());
                } catch {
                  console.error(
                    `Error downloading file ${file.filename} with Vercel function.`
                  );
                  failedFiles.push(file);
                }
              })
          );

          await Promise.all(promises);

          Swal.update({ title: 'Creating ZIP...', html: 'Please wait...' });
          Swal.showLoading();

          const zipBlob = await zip.generateAsync({ type: 'blob' });
          saveAs(zipBlob, zipName);
          Swal.close();

          if (failedFiles.length > 0) {
            const failedListHTML = failedFiles
              .map(
                (f) =>
                  `<li><a href="${f.url}" target="_blank">${f.filename}</a></li>`
              )
              .join('');

            await Swal.fire({
              position: 'top-end',
              icon: 'warning',
              title: `Some Downloads Failed`,
              html: `
              <p class="mb-3">
                <b>${failedFiles.length}</b> file${failedFiles.length > 1 ? 's' : ''} could not be downloaded.
              </p>
              <p>This may be due to CORS or server issues. Click "Retry" to attempt a manual download in a new tab.</p>
              <p class="mt-2">Affected files:</p>
              <ul class="list-inside list-disc max-h-36 overflow-y-auto">
                ${failedListHTML}
              </ul>
            `,
              backdrop: `rgba(0, 0, 0, 0.0)`,
              confirmButtonText: 'Retry with Workaround',
              allowOutsideClick: false,
              preConfirm: () => {
                for (let file of failedFiles) {
                  window.open(file.url);
                }
              },
              showCancelButton: true
            });
          }
        }
      });
    }
  }

  /**
   * Opens the modrinth page of all mods in the availableMods list in a new tab
   */
  linkAll() {
    for (let version of this.availableMods) {
      window.open(`https://modrinth.com/mod/${version.project.slug}`);
    }
  }

  View = View; // Expose the View enum to the template
}

export interface ExtendedVersion extends ModrinthVersion {
  versionStatus: VersionStatus; // Whether the version is updated, installed or outdated
  selected: boolean; // Whether the version was selected by the user
}

export enum VersionStatus {
  Updated,
  Installed,
  Outdated,
  Unspecified
}
