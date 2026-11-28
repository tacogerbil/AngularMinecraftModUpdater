import { Injectable } from '@angular/core';
import { LocalStorageBehaviorSubject } from '../misc/LocalStorageBehaviorSubject';

/** What to do with the files of a CurseForge pack. */
export enum PackMode {
  keep = 'Keep pack versions',
  update = 'Update to selected version'
}

/**
 * Service that stores the CurseForge pack mode, synced with local storage.
 */
@Injectable()
export class PackModeService {
  private packMode$ = new LocalStorageBehaviorSubject<PackMode>(
    'pack-mode',
    PackMode.update
  );
  packMode = this.packMode$.asObservable();

  setPackMode(mode: PackMode) {
    this.packMode$.next(mode);
  }
}
