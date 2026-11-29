import { Component, EventEmitter, inject, Input, Output } from '@angular/core';
import { ModrinthService } from '../../services/modrinth.service';
import { CollapseState } from '../../libraries/collapse/collapse-state';
import { scanButtonLabel } from '../../libraries/rate-limit-skip/rate-limit-skip';

/** Lists the items skipped for the rate limit and offers "Scan these". */
@Component({
  selector: 'app-skipped-section',
  templateUrl: './skipped-section.component.html',
  standalone: false
})
export class SkippedSectionComponent {
  @Input() names: string[] = [];
  /** True while a scan is running. */
  @Input() busy = false;
  @Output() scan = new EventEmitter<void>();

  readonly collapse = new CollapseState();
  readonly secondsUntilReset$ =
    inject(ModrinthService).getRateLimitSecondsUntilReset$;
  readonly label = scanButtonLabel;
}
