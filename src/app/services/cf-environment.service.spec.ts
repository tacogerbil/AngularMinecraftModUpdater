import { TestBed } from '@angular/core/testing';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { CfEnvironmentService } from './cf-environment.service';
import { FIRECRAWL_SCRAPE_PATH } from '../libraries/cf-environment/cf-environment';

const tick = () => new Promise((resolve) => setTimeout(resolve));

describe('CfEnvironmentService', () => {
  const url = 'https://www.curseforge.com/minecraft/mc-mods/ftb-teams-forge';
  let service: CfEnvironmentService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem('mu.cfEnv.404468');
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(CfEnvironmentService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => localStorage.removeItem('mu.cfEnv.404468'));

  it('scrapes, parses and caches the environment', async () => {
    const result = service.lookup('404468', url);
    await tick();
    const req = http.expectOne(FIRECRAWL_SCRAPE_PATH);
    expect(req.request.body.url).toBe(url);
    req.flush({
      success: true,
      data: { markdown: 'Environment\n\nClient & Server\n' }
    });
    expect(await result).toBe('client-server');
    expect(localStorage.getItem('mu.cfEnv.404468')).toContain('client-server');
    expect(await service.lookup('404468', url)).toBe('client-server');
    http.expectNone(FIRECRAWL_SCRAPE_PATH);
  });

  it('resolves null on a failed request and caches nothing', async () => {
    const result = service.lookup('404468', url);
    await tick();
    http
      .expectOne(FIRECRAWL_SCRAPE_PATH)
      .flush('no', { status: 404, statusText: 'Not Found' });
    expect(await result).toBeNull();
    expect(localStorage.getItem('mu.cfEnv.404468')).toBeNull();
  });

  it('never sends other hosts', async () => {
    expect(await service.lookup('1', 'https://modrinth.com/mod/x')).toBeNull();
    http.expectNone(FIRECRAWL_SCRAPE_PATH);
  });

  it('runs at most two scrapes at once', async () => {
    const lookups = ['a', 'b', 'c'].map((id) => service.lookup(id, url + id));
    await tick();
    const first = http.match(FIRECRAWL_SCRAPE_PATH);
    expect(first.length).toBe(2);
    first.forEach((r) => r.flush({ success: false }));
    await tick();
    const third = http.match(FIRECRAWL_SCRAPE_PATH);
    expect(third.length).toBe(1);
    third[0].flush({ success: false });
    expect(await Promise.all(lookups)).toEqual([null, null, null]);
  });
});
