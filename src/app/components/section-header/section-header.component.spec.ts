import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SectionHeaderComponent } from './section-header.component';
import { CollapseState } from '../../libraries/collapse/collapse-state';

@Component({
  template: `
    <app-section-header
      title="Client-side"
      [count]="3"
      [collapsed]="state.isCollapsed('a')"
      (toggle)="state.toggle('a')"
    >
      <button id="download" (click)="downloads = downloads + 1">
        Download all
      </button>
    </app-section-header>
  `,
  standalone: false
})
class HostComponent {
  state = new CollapseState();
  downloads = 0;
}

describe('SectionHeaderComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  const el = (selector: string): HTMLElement =>
    fixture.nativeElement.querySelector(selector);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [SectionHeaderComponent, HostComponent]
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
  });

  it('shows title and count, expanded', () => {
    expect(el('p').textContent).toContain('Client-side (3)');
    expect(
      el('[data-testid=section-toggle]').getAttribute('aria-expanded')
    ).toBe('true');
  });

  it('collapses and expands on click', () => {
    el('[data-testid=section-toggle]').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.state.isCollapsed('a')).toBeTrue();
    expect(
      el('[data-testid=section-toggle]').getAttribute('aria-expanded')
    ).toBe('false');
    el('[data-testid=section-toggle]').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.state.isCollapsed('a')).toBeFalse();
  });

  it('does not toggle when the projected button is clicked', () => {
    el('#download').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.downloads).toBe(1);
    expect(fixture.componentInstance.state.isCollapsed('a')).toBeFalse();
  });
});
