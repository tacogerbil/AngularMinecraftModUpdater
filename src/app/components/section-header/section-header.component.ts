import { Component, EventEmitter, Input, Output } from '@angular/core';

/** A result section header: chevron + title toggle, extra buttons projected on the right. */
@Component({
  selector: 'app-section-header',
  templateUrl: './section-header.component.html',
  host: { class: 'block' },
  standalone: false
})
export class SectionHeaderComponent {
  @Input() title = '';
  /** Shown as "Title (count)" when set. */
  @Input() count: number | null = null;
  @Input() collapsed = false;
  @Output() toggle = new EventEmitter<void>();

  get label(): string {
    return this.count === null ? this.title : `${this.title} (${this.count})`;
  }
}
