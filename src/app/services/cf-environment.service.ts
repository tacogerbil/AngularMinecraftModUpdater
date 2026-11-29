import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  CF_ENV_CACHE_PREFIX,
  FIRECRAWL_SCRAPE_PATH,
  isCurseforgeProjectUrl,
  parseCacheEntry,
  parseCfEnvironment
} from '../libraries/cf-environment/cf-environment';
import { Environment } from '../libraries/environment/environment';

const MAX_PARALLEL = 2;

interface ScrapeResponse {
  success?: boolean;
  data?: { markdown?: string };
}

/**
 * Looks up the "Environment" of CurseForge mods by scraping their project
 * page through the same-origin Firecrawl relay (nginx). Without the relay
 * (ng serve, tests) every lookup fails and resolves to null.
 */
@Injectable({ providedIn: 'root' })
export class CfEnvironmentService {
  private http = inject(HttpClient);
  private running = 0;
  private waiting: (() => void)[] = [];
  private inFlight = new Map<string, Promise<Environment | null>>();

  /**
   * Environment of a CurseForge project, from cache or a scrape.
   * Only curseforge.com URLs are sent. Never throws; null when unknown.
   */
  lookup(projectId: string, pageUrl: string): Promise<Environment | null> {
    if (!isCurseforgeProjectUrl(pageUrl)) return Promise.resolve(null);
    const cached = this.readCache(projectId);
    if (cached) return Promise.resolve(cached);
    let pending = this.inFlight.get(projectId);
    if (!pending) {
      pending = this.scrapeLimited(projectId, pageUrl).finally(() =>
        this.inFlight.delete(projectId)
      );
      this.inFlight.set(projectId, pending);
    }
    return pending;
  }

  private async scrapeLimited(
    projectId: string,
    pageUrl: string
  ): Promise<Environment | null> {
    await this.acquire();
    try {
      const environment = await this.scrape(pageUrl);
      if (environment) this.writeCache(projectId, environment);
      return environment;
    } finally {
      this.release();
    }
  }

  private async scrape(pageUrl: string): Promise<Environment | null> {
    try {
      const response = await firstValueFrom(
        this.http.post<ScrapeResponse>(FIRECRAWL_SCRAPE_PATH, {
          url: pageUrl,
          formats: ['markdown'],
          onlyMainContent: false
        })
      );
      const markdown = response?.data?.markdown;
      return response?.success && markdown
        ? parseCfEnvironment(markdown)
        : null;
    } catch {
      return null;
    }
  }

  private async acquire(): Promise<void> {
    if (this.running < MAX_PARALLEL) {
      this.running++;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.running--;
  }

  private readCache(projectId: string): Environment | null {
    try {
      const raw = localStorage.getItem(CF_ENV_CACHE_PREFIX + projectId);
      return parseCacheEntry(raw, Date.now())?.environment ?? null;
    } catch {
      return null;
    }
  }

  private writeCache(projectId: string, environment: Environment): void {
    try {
      localStorage.setItem(
        CF_ENV_CACHE_PREFIX + projectId,
        JSON.stringify({ environment, savedAt: Date.now() })
      );
    } catch {
      // Storage full or blocked: the scrape just runs again next time.
    }
  }
}
