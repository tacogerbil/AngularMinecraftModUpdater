import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PackModeSelectorComponent } from './pack-mode-selector.component';
import { PackModeService } from '../../services/packMode.service';
import { NO_ERRORS_SCHEMA } from '@angular/core';

describe('PackModeSelectorComponent', () => {
  let component: PackModeSelectorComponent;
  let fixture: ComponentFixture<PackModeSelectorComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [PackModeSelectorComponent],
      providers: [PackModeService],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();

    fixture = TestBed.createComponent(PackModeSelectorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
