import { Component, OnInit } from '@angular/core';
import { FilesService } from './services/files.service';
import { VersionsService } from './services/versions.service';
import { LoaderService } from './services/loader.service';
import { PackModeService } from './services/packMode.service';
import { Meta, Title } from '@angular/platform-browser';
import { CurseforgeSupportService } from './services/curseforgeSupport.service';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
  providers: [
    FilesService,
    VersionsService,
    LoaderService,
    CurseforgeSupportService,
    PackModeService
  ],
  standalone: false
})
export class AppComponent implements OnInit {
  title = 'Minecraft Mod Updater';
  activeTab: 'mods' | 'resourcepacks' = 'mods';

  constructor(
    private meta: Meta,
    private titleService: Title
  ) {}

  ngOnInit() {
    this.titleService.setTitle(this.title);
    this.meta.addTags([]);
  }
}
