import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { PackMode, PackModeService } from '../../services/packMode.service';

@Component({
  selector: 'app-pack-mode-selector',
  templateUrl: './pack-mode-selector.component.html',
  styleUrls: ['./pack-mode-selector.component.css'],
  standalone: false
})
export class PackModeSelectorComponent implements OnInit, OnDestroy {
  modes = Object.values(PackMode);
  mode!: PackMode;
  subscription!: Subscription;

  constructor(private packModeService: PackModeService) {}

  ngOnInit() {
    this.subscription = this.packModeService.packMode.subscribe((mode) => {
      this.mode = mode;
    });
  }

  onSelect(mode: string) {
    this.packModeService.setPackMode(mode as PackMode);
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
  }
}
