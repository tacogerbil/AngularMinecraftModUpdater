import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ModPanelComponent, VersionStatus } from './mod-panel.component';
import { FilesService } from '../../services/files.service';
import { VersionsService } from '../../services/versions.service';
import { LoaderService } from '../../services/loader.service';
import { CurseforgeSupportService } from '../../services/curseforgeSupport.service';
import { PackModeService } from '../../services/packMode.service';
import { ModrinthService } from '../../services/modrinth.service';
import { CurseforgeService } from '../../services/curseforge.service';
import { GitHubService } from '../../services/github.service';
import { InteroperabilityService } from '../../services/interoperability.service';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of } from 'rxjs';
import { swapSite } from '../../libraries/site-compare/site-compare';

describe('ModPanelComponent', () => {
  let component: ModPanelComponent;
  let fixture: ComponentFixture<ModPanelComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ModPanelComponent],
      providers: [
        FilesService,
        VersionsService,
        LoaderService,
        CurseforgeSupportService,
        PackModeService,
        ModrinthService,
        CurseforgeService,
        GitHubService,
        InteroperabilityService,
        provideHttpClient(),
        provideHttpClientTesting()
      ],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();

    fixture = TestBed.createComponent(ModPanelComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should pass empty loaders list for ResourcePacks in tryModrinth', async () => {
    const modrinthService = TestBed.inject(ModrinthService);
    const mockFile = new File(['dummy'], 'resourcepack.zip');
    const mockVersionData: any = { id: 'ver1', project_id: 'proj1' };
    const mockProjectData: any = {
      id: 'proj1',
      slug: 'resourcepack-slug',
      project_type: 'resourcepack',
      loaders: []
    };
    const mockVersionsData: any[] = [
      { id: 'ver2', game_versions: ['1.21.1'], loaders: ['minecraft'] }
    ];

    spyOn(modrinthService, 'getVersionFromHash').and.returnValue(
      of(mockVersionData)
    );
    spyOn(modrinthService, 'getProject').and.returnValue(of(mockProjectData));
    const getVersionsSpy = spyOn(
      modrinthService,
      'getVersionsFromId'
    ).and.returnValue(of(mockVersionsData));

    const mcVersion = { version: '1.21.1', selected: true, supported: true };
    const result = await (component as any).tryModrinth(
      'dummyhash',
      mockFile,
      mcVersion
    );

    expect(result).toBeTrue();
    expect(getVersionsSpy).toHaveBeenCalledWith('proj1', '1.21.1', []);
  });

  describe('annotateVersionStatus', () => {
    it('should mark version as Updated on a Minecraft version bump even if date_published is earlier (YACL scenario)', () => {
      // YACL scenario:
      // Installed: 3.9.7+26.2-fabric (published at 23:11:40)
      // Target: 3.9.7+26.3-fabric for MC 26.3 (published at 23:11:34, 6 seconds earlier!)
      const installedVersion: any = {
        id: 'DoR7RYgi',
        version_number: '3.9.7+26.2-fabric',
        game_versions: ['26.2'],
        date_published: new Date('2026-09-20T23:11:40.291025Z')
      };

      const targetVersions: any[] = [
        {
          id: 's9SjoFu1',
          version_number: '3.9.7+26.3-fabric',
          game_versions: ['26.3'],
          date_published: new Date('2026-09-20T23:11:34.251964Z')
        },
        {
          id: 'older26.3',
          version_number: '3.9.6+26.3-fabric',
          game_versions: ['26.3'],
          date_published: new Date('2026-07-19T12:41:24.596972Z')
        }
      ];

      const annotated = (component as any).annotateVersionStatus(
        installedVersion,
        targetVersions,
        '26.3'
      );

      expect(annotated[0].versionStatus).toBe(VersionStatus.Updated);
      expect(annotated[0].selected).toBeTrue();
      expect(annotated[1].versionStatus).toBe(VersionStatus.Outdated);
    });

    it('should mark exact ID matches as Installed', () => {
      const installedVersion: any = {
        id: 'ver1',
        version_number: '1.0.0',
        game_versions: ['1.20.1'],
        date_published: new Date('2026-01-01')
      };

      const targetVersions: any[] = [
        {
          id: 'ver2',
          version_number: '1.0.1',
          game_versions: ['1.20.1'],
          date_published: new Date('2026-01-02')
        },
        {
          id: 'ver1',
          version_number: '1.0.0',
          game_versions: ['1.20.1'],
          date_published: new Date('2026-01-01')
        }
      ];

      const annotated = (component as any).annotateVersionStatus(
        installedVersion,
        targetVersions,
        '1.20.1'
      );

      expect(annotated[0].versionStatus).toBe(VersionStatus.Updated);
      expect(annotated[1].versionStatus).toBe(VersionStatus.Installed);
    });

    it('should compare mod versions by semantic numbers on the same Minecraft version', () => {
      const installedVersion: any = {
        id: 'installedId',
        version_number: 'mc26.3-0.9.3-fabric',
        game_versions: ['26.3'],
        date_published: new Date('2026-05-01')
      };

      const targetVersions: any[] = [
        {
          id: 'newerMod',
          version_number: 'mc26.3-0.9.4-fabric',
          game_versions: ['26.3'],
          date_published: new Date('2026-04-01') // Earlier date, but higher mod version
        },
        {
          id: 'olderMod',
          version_number: 'mc26.3-0.9.2-fabric',
          game_versions: ['26.3'],
          date_published: new Date('2026-06-01') // Later date, but lower mod version
        }
      ];

      const annotated = (component as any).annotateVersionStatus(
        installedVersion,
        targetVersions,
        '26.3'
      );

      expect(annotated[0].versionStatus).toBe(VersionStatus.Updated);
      expect(annotated[1].versionStatus).toBe(VersionStatus.Outdated);
    });

    it('should mark versions as Outdated on a Minecraft version downgrade', () => {
      const installedVersion: any = {
        id: 'ver1',
        version_number: '1.0.0',
        game_versions: ['1.21.1'],
        date_published: new Date('2026-01-01')
      };

      const targetVersions: any[] = [
        {
          id: 'ver0',
          version_number: '1.0.0',
          game_versions: ['1.20.1'],
          date_published: new Date('2025-01-01')
        }
      ];

      const annotated = (component as any).annotateVersionStatus(
        installedVersion,
        targetVersions,
        '1.20.1'
      );

      expect(annotated[0].versionStatus).toBe(VersionStatus.Outdated);
    });

    it('should handle null installedVersion by setting Unspecified', () => {
      const targetVersions: any[] = [
        {
          id: 'ver1',
          version_number: '1.0.0',
          game_versions: ['1.20.1'],
          date_published: new Date('2026-01-01')
        }
      ];

      const annotated = (component as any).annotateVersionStatus(
        null,
        targetVersions,
        '1.20.1'
      );

      expect(annotated[0].versionStatus).toBe(VersionStatus.Unspecified);
      expect(annotated[0].selected).toBeTrue();
    });
  });

  describe('handleRequestError and startUpdateMods resilience', () => {
    it('should clear transientErrorFiles when removePreviousErrors is called on successful fallback', () => {
      const file = new File(['dummy'], 'fallback-mod.jar');
      component.handleRequestError(file);
      expect(
        (component as any).transientErrorFiles.has('fallback-mod.jar')
      ).toBeTrue();

      (component as any).removePreviousErrors(file);
      expect(
        (component as any).transientErrorFiles.has('fallback-mod.jar')
      ).toBeFalse();
    });

    it('should retain transient error status code in unresolvedMods instead of generic 404 when modrinth fails', async () => {
      const file = new File(['dummy-data'], 'failing-mod.jar');
      const modrinthService = TestBed.inject(ModrinthService);
      spyOn(modrinthService, 'getVersionFromHash').and.returnValue(
        of({ error: { message: 'Server down', status: 503 } })
      );
      // The CurseForge fallback runs after a Modrinth miss: keep it offline
      spyOn(
        TestBed.inject(CurseforgeService),
        'getFileFromBuffer'
      ).and.returnValue(of({ error: { message: 'Not found', status: 404 } }));

      await component.processFile(file, {
        version: '1.21.1',
        selected: true,
        type: 'release'
      });

      expect(component.unresolvedMods.length).toBe(1);
      expect(component.unresolvedMods[0].file.name).toBe('failing-mod.jar');
      expect(component.unresolvedMods[0].annotation?.error?.status).toBe(503);
      expect(component.unresolvedMods[0].annotation?.error?.message).toBe(
        'Server down'
      );
    });

    it('should not remove unrelated entries from processedFilesNames when handleRequestError is called for an unprocessed file', () => {
      component.processedFilesNames = [
        'already-processed-1.jar',
        'already-processed-2.jar'
      ];
      const failedFile = new File(['dummy'], 'failed-mod.jar');
      component.toProcess = [failedFile];

      component.handleRequestError(failedFile);

      expect(component.processedFilesNames).toEqual([
        'already-processed-1.jar',
        'already-processed-2.jar'
      ]);
      expect(component.toProcess.length).toBe(0);
    });

    it('should keep loadingPercent within [0, 1] and set loading to false when processing a single file', (done) => {
      const modrinthService = TestBed.inject(ModrinthService);
      const mockFile = new File(['dummy-content'], 'single-mod.jar');
      component.files = [mockFile];
      component.mcVersions = [
        { version: '1.21.1', selected: true, type: 'release' }
      ];

      spyOn(modrinthService, 'getVersionFromHash').and.returnValue(
        of({
          id: 'v1',
          project_id: 'p1',
          version_number: '1.0.0',
          game_versions: ['1.21.1'],
          date_published: new Date(),
          files: [],
          dependencies: []
        } as any)
      );
      spyOn(modrinthService, 'getProject').and.returnValue(
        of({
          id: 'p1',
          slug: 'single-mod',
          title: 'Single Mod',
          project_type: 'mod',
          loaders: ['fabric']
        } as any)
      );
      spyOn(modrinthService, 'getVersionsFromId').and.returnValue(
        of([
          {
            id: 'v1',
            project_id: 'p1',
            version_number: '1.0.0',
            game_versions: ['1.21.1'],
            date_published: new Date(),
            files: [],
            dependencies: []
          } as any
        ])
      );
      // The CurseForge comparison runs after a Modrinth hit: keep it offline
      spyOn(
        TestBed.inject(CurseforgeService),
        'getFileFromBuffer'
      ).and.returnValue(of({ error: { message: 'Not found', status: 404 } }));

      component.startUpdateMods().then(() => {
        expect(component.loadingPercent).toBeGreaterThanOrEqual(0);
        expect(component.loadingPercent).toBeLessThanOrEqual(1);

        setTimeout(() => {
          expect(component.loading).toBeFalse();
          expect(component.availableMods.length).toBe(1);
          done();
        }, 350);
      });
    });
  });

  describe('modSections', () => {
    const mkMod = (
      id: string,
      type: string,
      environment?: any,
      isDependency = false
    ) =>
      ({
        project: { id, title: id, project_type: type },
        versions: [],
        isDependency,
        environment
      }) as any;

    it('groups primary mods by environment, skips empty groups and dependencies', () => {
      component.availableMods = [
        mkMod('a', 'mod', 'client-side'),
        mkMod('b', 'mod', 'client-server'),
        mkMod('c', 'shader', 'client-side'),
        mkMod('d', 'mod', 'client-side', true)
      ];
      const sections = component.modSections;
      expect(sections.map((s) => s.key)).toEqual([
        'client-side',
        'client-server',
        'other'
      ]);
      expect(sections[0].mods.map((m) => m.project.id)).toEqual(['a']);
    });

    it('shows the unknown section only when it has mods', () => {
      component.availableMods = [mkMod('a', 'mod')];
      expect(component.modSections.map((s) => s.key)).toEqual(['unknown']);
    });

    it('downloadGroup zips only the files of that group', () => {
      const withFile = (m: any, name: string) => {
        m.versions = [
          {
            selected: true,
            files: [{ primary: true, filename: name, url: 'https://x/' + name }]
          }
        ];
        return m;
      };
      component.availableMods = [
        withFile(mkMod('a', 'mod', 'client-side'), 'a.jar'),
        withFile(mkMod('b', 'mod', 'client-server'), 'b.jar')
      ];
      const spy = spyOn(component, 'downloadMultiple');
      component.downloadGroup('client-side');
      expect(spy).toHaveBeenCalledWith(
        [jasmine.objectContaining({ filename: 'a.jar' })],
        'client-side.zip'
      );
    });
  });
  describe('Modrinth vs CurseForge comparison', () => {
    const MC = { version: '1.21.1', selected: true, type: 'release' };
    const DAY = 86_400_000;
    const at = (days: number) => new Date(Date.UTC(2026, 0, 1) + days * DAY);
    const mrVersion = (days: number) =>
      ({
        id: 'mr1',
        project_id: 'p1',
        version_number: '1.0',
        game_versions: ['1.21.1'],
        loaders: ['fabric'],
        date_published: at(days).toISOString(),
        files: [{ url: 'https://cdn.modrinth.com/a.jar', primary: true }],
        dependencies: []
      }) as any;
    const cfFile = (id: number, days: number) =>
      ({
        id,
        modId: 7,
        fileName: `cf-${id}.jar`,
        displayName: `cf-${id}`,
        fileDate: at(days).toISOString(),
        downloadUrl: `https://edge.forgecdn.net/files/${id}/cf.jar`,
        downloadCount: 1,
        releaseType: 1,
        fileLength: 1,
        fileFingerprint: 1,
        gameVersions: ['1.21.1', 'Fabric'],
        hashes: []
      }) as any;

    function stub(modrinthDays: number, cfFiles: any[], cfMissing = false) {
      component.mcVersions = [MC] as any;
      component.curseforgeSupport = true;
      const mr = TestBed.inject(ModrinthService);
      const cf = TestBed.inject(CurseforgeService);
      spyOn(mr, 'getVersionFromHash').and.returnValue(
        of(mrVersion(modrinthDays))
      );
      spyOn(mr, 'getProject').and.returnValue(
        of({
          id: 'p1',
          slug: 's',
          title: 'T',
          project_type: 'mod',
          loaders: ['fabric'],
          server_side: 'required'
        } as any)
      );
      spyOn(mr, 'getVersionsFromId').and.returnValue(
        of([mrVersion(modrinthDays)])
      );
      spyOn(cf, 'getFileFromBuffer').and.returnValue(
        of(cfMissing ? { error: { message: 'none', status: 404 } } : cfFiles[0])
      );
      spyOn(cf, 'getMod').and.returnValue(
        of({
          id: 7,
          latestFilesIndexes: cfFiles.map((f) => ({
            fileId: f.id,
            gameVersion: '1.21.1',
            modLoader: 4,
            filename: f.fileName,
            releaseType: 1,
            gameVersionTypeId: 1
          })),
          links: {},
          screenshots: [],
          categories: [],
          authors: [],
          logo: { url: '' }
        } as any)
      );
      spyOn(cf, 'getFileFromIndex').and.callFake((id: number) =>
        of(cfFiles.find((f) => f.id === id))
      );
      spyOn(cf, 'getModFileChangelog').and.returnValue(
        of('cf changelog' as any)
      );
    }

    it('defaults to CurseForge when its file is newer and keeps the environment', async () => {
      stub(0, [cfFile(1, 90)]);
      await component.processFile(new File(['x'], 'a.jar'), MC as any);
      const mod = component.availableMods[0];
      expect(mod.site).toBe('curseforge');
      expect(mod.alternative!.site).toBe('modrinth');
      expect(mod.siteBadge).toBe('Newer on CurseForge (+3 months)');
      expect(mod.versions[0].id).toBe('1');
      expect(mod.environment).toBe('client-server');
    });

    it('keeps Modrinth on a tie and shows no badge', async () => {
      stub(0, [cfFile(1, 0.5)]);
      await component.processFile(new File(['x'], 'a.jar'), MC as any);
      const mod = component.availableMods[0];
      expect(mod.site).toBe('modrinth');
      expect(mod.siteBadge).toBeNull();
      expect(mod.alternative!.site).toBe('curseforge');
    });

    it('keeps Modrinth when it is newer', async () => {
      stub(30, [cfFile(1, 0)]);
      await component.processFile(new File(['x'], 'a.jar'), MC as any);
      const mod = component.availableMods[0];
      expect(mod.site).toBe('modrinth');
      expect(mod.siteBadge).toBe('Newer on Modrinth (+1 month)');
    });

    it('does nothing when the mod is only on Modrinth', async () => {
      stub(0, [cfFile(1, 90)], true);
      await component.processFile(new File(['x'], 'a.jar'), MC as any);
      const mod = component.availableMods[0];
      expect(mod.alternative).toBeUndefined();
      expect(mod.versions[0].id).toBe('mr1');
    });

    it('does not compare when curseforgeSupport is off', async () => {
      stub(0, [cfFile(1, 90)]);
      component.curseforgeSupport = false;
      await component.processFile(new File(['x'], 'a.jar'), MC as any);
      expect(component.availableMods[0].alternative).toBeUndefined();
    });

    it('switching sites swaps the files used for download', async () => {
      stub(0, [cfFile(1, 90)]);
      await component.processFile(new File(['x'], 'a.jar'), MC as any);
      const mod = component.availableMods[0];
      Object.assign(mod, swapSite(mod));
      expect(mod.site).toBe('modrinth');
      expect(mod.versions[0].files[0].url).toBe(
        'https://cdn.modrinth.com/a.jar'
      );
    });
  });
});
