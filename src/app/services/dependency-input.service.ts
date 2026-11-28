import { Injectable } from '@angular/core';

/**
 * Remembers the files of the last update run. The dropzone empties itself
 * once files are processed, but the dependency map still needs them.
 */
@Injectable({ providedIn: 'root' })
export class DependencyInputService {
  private remembered = new Map<string, File>();

  /** Keeps the given files (by name) for the dependency map. */
  remember(files: File[]): void {
    for (const file of files) this.remembered.set(file.name, file);
  }

  /** Remembered files plus `current`; a current file wins over a remembered one. */
  all(current: File[] = []): File[] {
    const merged = new Map(this.remembered);
    for (const file of current) merged.set(file.name, file);
    return [...merged.values()];
  }

  clear(): void {
    this.remembered.clear();
  }
}
