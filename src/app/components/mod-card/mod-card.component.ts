import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CurseforgeService } from '../../services/curseforge.service';
import { ModrinthProject } from '../../libraries/modrinth/types.modrinth';
import {
  ExtendedVersion,
  VersionStatus
} from '../mod-panel/mod-panel.component';
import { Site, siteName } from '../../libraries/site-compare/site-compare';
import {
  describeOriginal,
  OriginalVersion
} from '../../libraries/original-version/original-version';
import { Environment } from '../../libraries/environment/environment';
import { isCurseforgeProjectUrl } from '../../libraries/cf-environment/cf-environment';
import {
  environmentLabel,
  EnvironmentLabel
} from '../../libraries/environment/environment-label';
import {
  loadRequirements,
  RequirementsState
} from '../../libraries/jar-requirements/requirements-loader';
import { animate, style, transition, trigger } from '@angular/animations';

@Component({
  selector: 'app-mod-card',
  templateUrl: './mod-card.component.html',
  styleUrls: ['./mod-card.component.css'],
  animations: [
    trigger('slideInOut', [
      transition(':enter', [
        style({ height: 0 }),
        animate('150ms ease-out', style({ height: '*' }))
      ]),
      transition(':leave', [
        animate('150ms ease-in', style({ height: 0, opacity: 0 }))
      ])
    ])
  ],
  standalone: false
})
export class ModCardComponent {
  @Input() versions!: ExtendedVersion[];
  @Input() project!: ModrinthProject;
  @Input() view!: View;
  /** Site of the shown files, the other site (if it has files) and the badge. */
  @Input() site?: Site;
  @Input() otherSite?: Site;
  @Input() siteBadge?: string | null;
  /** Set when the files are for a loader other than the selected one. */
  @Input() loaderNote?: string;
  /** Extra hint line (for example for Fabric API). */
  @Input() note?: string;
  /** What the input had; shown under the title. */
  @Input() original?: OriginalVersion;
  /** Classified environment of the mod; drives the Client/Server label. */
  @Input() environment?: Environment;
  @Output() siteSwitch = new EventEmitter<void>();
  readonly siteLabel = siteName;

  showChangelog = false;
  private curseforge = inject(CurseforgeService);
  /** Requirements results by file URL (memory only). */
  private requirementsCache = new Map<string, RequirementsState>();
  /** File URL whose requirements panel is open; null when closed. */
  private requirementsOpenFor: string | null = null;

  get selectedVersion(): ExtendedVersion {
    return this.versions.find((v) => v.selected)!;
  }

  set selectedVersion(version: ExtendedVersion) {
    this.versions.find((v) => v.selected)!.selected = false;
    this.versions.find((v) => v.id === version.id)!.selected = true;
  }

  /** Label and icon for where the mod has to be installed. */
  get envLabel(): EnvironmentLabel {
    return environmentLabel({
      environment: this.environment,
      serverSide: this.project?.server_side,
      projectType: this.project?.project_type
    });
  }

  /** "(was: file.jar · MC 1.20.1 · Forge · unchanged)" or null. */
  get originalLine(): string | null {
    return describeOriginal(this.original, this.selectedVersion);
  }

  get fileUrl() {
    return (
      this.selectedVersion.files.find((f) => f.primary) ||
      this.selectedVersion.files[0]
    ).url;
  }

  /** State to show in the requirements panel, or null when it is hidden. */
  get requirements(): RequirementsState | null {
    const url = this.requirementsOpenFor;
    if (!url || url !== this.fileUrl) return null;
    return this.requirementsCache.get(url) ?? null;
  }

  /** Reads the selected jar's declared requirements (cached per URL). */
  async showRequirements() {
    const url = this.fileUrl;
    this.requirementsOpenFor = url;
    if (this.requirementsCache.get(url)?.status === 'ok') return;
    this.requirementsCache.set(url, { status: 'loading' });
    this.requirementsCache.set(url, await loadRequirements(url));
  }

  get isGitHubMod() {
    return this.selectedVersion.id.startsWith('github-');
  }

  get isCurseforgeMod() {
    return isCurseforgeProjectUrl(this.project?.project_url);
  }

  get authorUrl() {
    if (this.isCurseforgeMod) {
      return `https://www.curseforge.com/members/${encodeURIComponent(this.selectedVersion.author_id)}/projects`;
    }
    return this.isGitHubMod
      ? `https://github.com/${this.selectedVersion.author_id}`
      : `https://modrinth.com/user/${this.selectedVersion.author_id}`;
  }

  get authorLinkTitle() {
    if (this.isCurseforgeMod) return "Open the Author's CurseForge Page";
    return this.isGitHubMod
      ? "Open the Author's GitHub Profile"
      : "Open the Author's Modrinth Page";
  }

  toggleChangelog() {
    this.showChangelog = !this.showChangelog;
    if (this.showChangelog) void this.loadCurseforgeChangelog();
  }

  /**
   * CurseForge files picked by the site comparison come without a changelog;
   * fetch it the first time it is opened.
   */
  private async loadCurseforgeChangelog() {
    const version = this.selectedVersion;
    if (this.site !== 'curseforge' || version.changelog) return;
    const changelog = await firstValueFrom(
      this.curseforge.getModFileChangelog(
        Number(version.project_id),
        Number(version.id)
      )
    );
    version.changelog = this.curseforge.isAnnotatedError(changelog)
      ? 'Changelog could not be loaded.'
      : changelog;
  }

  protected readonly View = View;
  protected readonly VersionStatus = VersionStatus;
}

export enum View {
  Grid,
  List
}
