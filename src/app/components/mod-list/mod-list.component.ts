import { Component, Input } from '@angular/core';
import { Mod } from '../mod-panel/mod-panel.component';
import { swapSite } from '../../libraries/site-compare/site-compare';
import { View } from '../mod-card/mod-card.component';

@Component({
  selector: 'app-mod-list',
  templateUrl: './mod-list.component.html',
  styleUrls: ['./mod-list.component.css'],
  standalone: false
})
export class ModListComponent {
  @Input() mods: Mod[] = [];
  @Input() view: View = View.List;
  @Input() order: string[] = [];

  View = View;

  /** Shows the other site's files on this card (environment stays as is). */
  switchSite(mod: Mod): void {
    Object.assign(mod, swapSite(mod));
  }
}
