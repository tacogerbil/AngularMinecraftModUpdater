import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { SkippedSectionComponent } from './skipped-section.component';
import { SectionHeaderComponent } from '../section-header/section-header.component';
import { ModrinthService } from '../../services/modrinth.service';

describe('SkippedSectionComponent', () => {
  let fixture: ComponentFixture<SkippedSectionComponent>;
  const button = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('[data-testid=scan-skipped]');

  const setup = async (seconds: number | null) => {
    await TestBed.configureTestingModule({
      declarations: [SkippedSectionComponent, SectionHeaderComponent],
      providers: [
        {
          provide: ModrinthService,
          useValue: { getRateLimitSecondsUntilReset$: of(seconds) }
        }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(SkippedSectionComponent);
    fixture.componentInstance.names = ['a.jar', '[Pack] b'];
    fixture.detectChanges();
  };

  it('lists the names with the count', async () => {
    await setup(null);
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Skipped to avoid the rate limit (2)');
    expect(text).toContain('a.jar');
    expect(text).toContain('[Pack] b');
  });

  it('enables "Scan these" once the limit has reset and emits', async () => {
    await setup(0);
    let scans = 0;
    fixture.componentInstance.scan.subscribe(() => scans++);
    expect(button().disabled).toBeFalse();
    button().click();
    expect(scans).toBe(1);
  });

  it('disables the button and shows the wait before the reset', async () => {
    await setup(30);
    expect(button().disabled).toBeTrue();
    expect(button().textContent).toContain('wait 30s');
  });

  it('disables the button while a scan runs', async () => {
    await setup(0);
    fixture.componentInstance.busy = true;
    fixture.detectChanges();
    expect(button().disabled).toBeTrue();
  });
});
