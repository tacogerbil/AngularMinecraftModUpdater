import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { DependencyMapComponent } from './dependency-map.component';
import { FilesService } from '../../services/files.service';
import { DependencyMapService } from '../../services/dependency-map.service';
import { buildGraph } from '../../libraries/dependency-graph/build-graph';
import { rec } from '../../libraries/dependency-graph/graph-fixtures';

describe('DependencyMapComponent', () => {
  let fixture: ComponentFixture<DependencyMapComponent>;
  let component: DependencyMapComponent;

  beforeEach(async () => {
    const graph = buildGraph([
      rec('a', ['lib', 'gone']),
      rec('b', ['lib']),
      rec('lib')
    ]);
    await TestBed.configureTestingModule({
      declarations: [DependencyMapComponent],
      imports: [FormsModule],
      providers: [
        FilesService,
        {
          provide: DependencyMapService,
          useValue: { build: async () => ({ graph, notes: [] }) }
        }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(DependencyMapComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('asks for files first', async () => {
    await component.build();
    expect(component.error).toContain('Add mods');
  });

  it('builds, collapsed, and previews a removal', async () => {
    TestBed.inject(FilesService).setFiles([new File([], 'a.jar')]);
    await component.build();
    expect(component.summary!.roots).toBe(2);
    expect(component.rows.length).toBe(2);
    component.toggleRemoved('a');
    component.toggleRemoved('b');
    expect(component.removalNames).toBe('LIB');
  });

  it('highlights related mods on click', async () => {
    TestBed.inject(FilesService).setFiles([new File([], 'a.jar')]);
    await component.build();
    component.select('lib');
    expect([...component.needs].sort()).toEqual(['a', 'b']);
    component.select('lib');
    expect(component.needs.size).toBe(0);
  });
});
