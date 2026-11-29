import { Environment } from '../environment/environment';
import { ProjectType } from '../modrinth/types.modrinth';

/** Same-origin nginx relay to the Firecrawl scrape endpoint. */
export const FIRECRAWL_SCRAPE_PATH = '/firecrawl/v2/scrape';

/** localStorage key prefix; the CurseForge project id follows. */
export const CF_ENV_CACHE_PREFIX = 'mu.cfEnv.';

/** How long a scraped value is trusted. */
export const CF_ENV_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** A cached scrape result. */
export interface CfEnvCacheEntry {
  environment: Environment;
  /** Epoch milliseconds of the scrape. */
  savedAt: number;
}

/**
 * Reads the "Environment" value of a CurseForge project page.
 *
 * The value is on the next non-empty line after a line that is exactly
 * `Environment`. "Client" is client-side; "Server" and "Client & Server"
 * are client-server. Anything else (or no such line) is null.
 */
export function parseCfEnvironment(markdown: string): Environment | null {
  const lines = markdown.split('\n').map((line) => line.trim());
  const at = lines.indexOf('Environment');
  if (at === -1) return null;
  const value = lines.slice(at + 1).find((line) => line !== '');
  switch (value) {
    case 'Client':
      return 'client-side';
    case 'Server':
    case 'Client & Server':
      return 'client-server';
    default:
      return null;
  }
}

/** True only for http(s) pages on curseforge.com (the only URLs ever scraped). */
export function isCurseforgeProjectUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'curseforge.com' ||
        parsed.hostname === 'www.curseforge.com')
    );
  } catch {
    return false;
  }
}

/** Reads a stored cache entry; null when missing, malformed or expired. */
export function parseCacheEntry(
  raw: string | null,
  now: number
): CfEnvCacheEntry | null {
  if (!raw) return null;
  try {
    const entry = JSON.parse(raw) as Partial<CfEnvCacheEntry>;
    const valid =
      (entry.environment === 'client-side' ||
        entry.environment === 'client-server') &&
      typeof entry.savedAt === 'number';
    if (!valid || now - entry.savedAt! > CF_ENV_CACHE_TTL_MS) return null;
    return entry as CfEnvCacheEntry;
  } catch {
    return null;
  }
}

/**
 * True for a mod result that is still unclassified and lives on
 * CurseForge (its project page is on curseforge.com): worth a scrape.
 */
export function needsEnvironmentScrape(mod: {
  environment?: Environment;
  project: { project_type: ProjectType; project_url: string };
}): boolean {
  return (
    (mod.environment ?? 'unknown') === 'unknown' &&
    mod.project.project_type === ProjectType.Mod &&
    isCurseforgeProjectUrl(mod.project.project_url)
  );
}
