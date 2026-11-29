import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { saveAs } from 'file-saver';
import {
  BuiltServerPack,
  LoadedResourcePack,
  ResourcePackService
} from '../../services/resource-pack.service';
import { VersionsService } from '../../services/versions.service';
import { computePackOrder } from '../../libraries/resourcepacks/order';
import {
  resolveTargetPackFormat,
  SERVER_PACK_SIZE_LIMIT_BYTES
} from '../../libraries/resourcepacks/pack-format';
import { OrderedPack } from '../../libraries/resourcepacks/types';

/** View model for one row in the Resource Packs priority list. */
export interface ResourcePackRow {
  pack: LoadedResourcePack;
  order: OrderedPack;
}

@Component({
  selector: 'app-resource-pack-panel',
  templateUrl: './resource-pack-panel.component.html',
  standalone: false
})
export class ResourcePackPanelComponent implements OnInit, OnDestroy {
  private rpService = inject(ResourcePackService);
  private versionsService = inject(VersionsService);

  packs = new Map<string, LoadedResourcePack>();
  rows: ResourcePackRow[] = [];
  manualOrder: string[] | undefined;
  notes: string[] = [];
  expandedClashes = new Set<string>();
  loading = false;
  building = false;
  dragIndex: number | null = null;
  dragOverIndex: number | null = null;
  lastBuild: BuiltServerPack | null = null;
  selectedMcVersion: string | null = null;
  readonly sizeLimitBytes = SERVER_PACK_SIZE_LIMIT_BYTES;
  private nextDropIndex = 0;
  private sub?: Subscription;

  ngOnInit(): void {
    this.sub = this.versionsService.versions.subscribe((list) => {
      const next = list.find((v) => v.selected)?.version ?? null;
      if (next !== this.selectedMcVersion) {
        this.selectedMcVersion = next;
        this.lastBuild = null;
        if (this.packs.size > 0) this.recomputeOrder();
      }
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get targetFormatInfo(): { packFormat: number; fromMcVersion: boolean } {
    const mcmetas =
      this.rows.length > 0
        ? this.rows.map((r) => r.pack.input.mcmeta)
        : [...this.packs.values()].map((p) => p.input.mcmeta);
    return resolveTargetPackFormat(mcmetas, this.selectedMcVersion);
  }

  get exceedsLimit(): boolean {
    return !!this.lastBuild && this.lastBuild.sizeBytes > this.sizeLimitBytes;
  }

  /** Handles one or more dropped `.zip` files; adds them to the existing list. */
  async onSelect(event: { addedFiles: File[] }): Promise<void> {
    const zipFiles = (event.addedFiles ?? []).filter((f) =>
      f.name.toLowerCase().endsWith('.zip')
    );
    if (zipFiles.length === 0) return;
    this.loading = true;
    this.lastBuild = null;
    const newPacks: LoadedResourcePack[] = [];
    try {
      for (const file of zipFiles) {
        const loaded = await this.readOneFile(file);
        if (!loaded) continue;
        this.packs.set(loaded.input.id, loaded);
        newPacks.push(loaded);
      }
      if (newPacks.length > 0) {
        await this.rpService.lookupMetadata(newPacks);
        this.recomputeOrder();
      }
    } finally {
      this.loading = false;
    }
  }

  /** Removes a pack from the list and recomputes the priority order. */
  removePack(id: string): void {
    this.packs.delete(id);
    if (this.manualOrder) {
      this.manualOrder = this.manualOrder.filter((x) => x !== id);
      if (this.manualOrder.length === 0) this.manualOrder = undefined;
    }
    this.lastBuild = null;
    this.recomputeOrder();
  }

  /** Clears manual drag overrides and restores the computed order. */
  resetOrder(): void {
    this.manualOrder = undefined;
    this.recomputeOrder();
  }

  /** Builds and downloads `server-resourcepack.zip` in the current display order. */
  async buildServerPack(): Promise<void> {
    if (this.rows.length === 0 || this.building) return;
    this.building = true;
    try {
      const orderedPacks = this.rows.map((r) => r.pack);
      this.lastBuild = await this.rpService.buildMergedZip(
        orderedPacks,
        this.selectedMcVersion
      );
      saveAs(this.lastBuild.blob, 'server-resourcepack.zip');
    } finally {
      this.building = false;
    }
  }

  toggleClash(packId: string, otherId: string): void {
    const key = `${packId}::${otherId}`;
    if (this.expandedClashes.has(key)) this.expandedClashes.delete(key);
    else this.expandedClashes.add(key);
  }

  isClashExpanded(packId: string, otherId: string): boolean {
    return this.expandedClashes.has(`${packId}::${otherId}`);
  }

  onDragStart(index: number): void {
    this.dragIndex = index;
  }

  onDragOver(event: DragEvent, index: number): void {
    event.preventDefault();
    this.dragOverIndex = index;
  }

  onDrop(event: DragEvent, targetIndex: number): void {
    event.preventDefault();
    if (this.dragIndex !== null && this.dragIndex !== targetIndex) {
      this.moveRow(this.dragIndex, targetIndex);
    }
    this.dragIndex = null;
    this.dragOverIndex = null;
  }

  onDragEnd(): void {
    this.dragIndex = null;
    this.dragOverIndex = null;
  }

  moveRow(from: number, to: number): void {
    if (to < 0 || to >= this.rows.length || from === to) return;
    const ids = this.rows.map((r) => r.pack.input.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    this.manualOrder = ids;
    this.lastBuild = null;
    this.recomputeOrder();
  }

  formatBytes(bytes: number): string {
    if (bytes >= 1024 * 1024)
      return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
    return `${bytes} B`;
  }

  sourceLabel(source: string): string {
    if (source === 'modrinth') return 'Modrinth';
    if (source === 'curseforge') return 'CurseForge';
    return 'local';
  }

  private async readOneFile(file: File): Promise<LoadedResourcePack | null> {
    try {
      const loaded = await this.rpService.readZip(file, this.nextDropIndex);
      if (this.packs.has(loaded.input.id)) {
        this.notes = [...this.notes, `Skipped duplicate: ${file.name}`];
        return null;
      }
      this.nextDropIndex++;
      return loaded;
    } catch {
      this.notes = [...this.notes, `Could not read zip: ${file.name}`];
      return null;
    }
  }

  private recomputeOrder(): void {
    const inputs = [...this.packs.values()].map((p) => p.input);
    const initial = resolveTargetPackFormat(
      inputs.map((i) => i.mcmeta),
      this.selectedMcVersion
    );
    let res = computePackOrder(inputs, this.manualOrder, initial.packFormat);
    if (!initial.fromMcVersion && res.ordered.length > 0) {
      const topMcmetas = res.ordered.map(
        (o) => this.packs.get(o.id)!.input.mcmeta
      );
      const topFormat = resolveTargetPackFormat(topMcmetas, null).packFormat;
      if (topFormat !== initial.packFormat) {
        res = computePackOrder(inputs, this.manualOrder, topFormat);
      }
    }
    this.rows = res.ordered.map((order) => ({
      pack: this.packs.get(order.id)!,
      order
    }));
  }
}
