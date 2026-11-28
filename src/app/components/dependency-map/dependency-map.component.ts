import { Component, inject } from '@angular/core';
import { FilesService } from '../../services/files.service';
import { DependencyInputService } from '../../services/dependency-input.service';
import { DependencyMapService } from '../../services/dependency-map.service';
import {
  findIncompatiblePairs,
  findLeftovers,
  findMissing,
  findShared,
  GraphSummary,
  previewRemoval,
  relatedTo,
  summarizeGraph,
  findRoots
} from '../../libraries/dependency-graph/analysis';
import { flattenTree, TreeRow } from '../../libraries/dependency-graph/tree';
import { DepGraph, DepNode } from '../../libraries/dependency-graph/types';

export type MapView =
  'tree' | 'leftovers' | 'missing' | 'shared' | 'incompatible';

/** The "Dependency map" view: a collapsible tree plus flag lists. */
@Component({
  selector: 'app-dependency-map',
  templateUrl: './dependency-map.component.html',
  styleUrls: ['./dependency-map.component.css'],
  standalone: false
})
export class DependencyMapComponent {
  private filesService = inject(FilesService);
  private input = inject(DependencyInputService);
  private mapService = inject(DependencyMapService);

  open = false;
  loading = false;
  error = '';
  notes: string[] = [];

  graph: DepGraph | null = null;
  summary: GraphSummary | null = null;
  view: MapView = 'tree';
  search = '';
  rows: TreeRow[] = [];
  list: DepNode[] = [];
  pairs: [DepNode, DepNode][] = [];
  removed = new Set<string>();
  removalLeftovers: DepNode[] = [];
  removalNames = '';
  private removalLeftoverIds = new Set<string>();
  selectedId: string | null = null;
  pulls = new Set<string>();
  needs = new Set<string>();

  private rootIds: string[] = [];
  private expanded = new Set<string>();
  private currentFiles: File[] = [];

  constructor() {
    this.filesService.files.subscribe((files) => (this.currentFiles = files));
  }

  /** Looks up the dependencies of the loaded files and shows the map. */
  async build() {
    const files = this.input.all(this.currentFiles);
    if (files.length === 0) {
      this.error = 'Add mods or a pack first.';
      return;
    }
    this.loading = true;
    this.error = '';
    try {
      const result = await this.mapService.build(files);
      this.notes = result.notes;
      this.setGraph(result.graph);
    } catch (e) {
      console.error('Dependency map failed:', e);
      this.error = 'Could not build the dependency map.';
    } finally {
      this.loading = false;
    }
  }

  private setGraph(graph: DepGraph) {
    this.graph = graph;
    this.summary = summarizeGraph(graph);
    this.rootIds = findRoots(graph).map((n) => n.id);
    this.expanded.clear();
    this.removed.clear();
    this.selectedId = null;
    this.view = 'tree';
    this.refresh();
  }

  setView(view: MapView) {
    this.view = this.view === view ? 'tree' : view;
    this.refresh();
  }

  toggleRow(row: TreeRow) {
    if (!row.expandable) return;
    if (!this.expanded.delete(row.key)) this.expanded.add(row.key);
    this.refresh();
  }

  collapseAll() {
    this.expanded.clear();
    this.refresh();
  }

  /** Highlights what the mod pulls in and what needs it. */
  select(id: string) {
    this.selectedId = this.selectedId === id ? null : id;
    const related =
      this.selectedId && this.graph
        ? relatedTo(this.graph, this.selectedId)
        : { pulls: new Set<string>(), needs: new Set<string>() };
    this.pulls = related.pulls;
    this.needs = related.needs;
  }

  toggleRemoved(id: string) {
    if (!this.removed.delete(id)) this.removed.add(id);
    this.refresh();
  }

  node(id: string): DepNode {
    return this.graph!.nodes.get(id)!;
  }

  names(ids: string[]): string {
    return ids.map((id) => this.node(id).name).join(', ');
  }

  isLeftover(id: string): boolean {
    return this.removalLeftoverIds.has(id);
  }

  /** Recomputes what the current view shows. */
  refresh() {
    const graph = this.graph;
    if (!graph) return;
    this.removalLeftovers = previewRemoval(graph, this.removed);
    this.removalLeftoverIds = new Set(this.removalLeftovers.map((n) => n.id));
    this.removalNames = this.removalLeftovers.map((n) => n.name).join(', ');
    this.rows = flattenTree(graph, this.rootIds, {
      expanded: this.expanded,
      search: this.search
    });
    this.list = this.flagList(graph);
    this.pairs =
      this.view === 'incompatible' ? findIncompatiblePairs(graph) : [];
  }

  private flagList(graph: DepGraph): DepNode[] {
    const needle = this.search.trim().toLowerCase();
    const lists: Partial<Record<MapView, DepNode[]>> = {
      leftovers: this.view === 'leftovers' ? findLeftovers(graph) : [],
      missing: this.view === 'missing' ? findMissing(graph) : [],
      shared: this.view === 'shared' ? findShared(graph) : []
    };
    return (lists[this.view] ?? []).filter((n) =>
      n.name.toLowerCase().includes(needle)
    );
  }
}
