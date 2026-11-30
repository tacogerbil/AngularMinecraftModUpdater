import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ModCardComponent } from './mod-card.component';

describe('ModCardComponent', () => {
  let component: ModCardComponent;
  let fixture: ComponentFixture<ModCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ModCardComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();

    fixture = TestBed.createComponent(ModCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('links CurseForge authors to their CurseForge member page', () => {
    component.project = {
      project_url: 'https://www.curseforge.com/minecraft/mc-mods/x'
    } as any;
    component.versions = [
      { id: '1', author_id: 'Al ice', selected: true }
    ] as any;
    expect(component.authorUrl).toBe(
      'https://www.curseforge.com/members/Al%20ice/projects'
    );
    expect(component.authorLinkTitle).toBe("Open the Author's CurseForge Page");
  });
});
