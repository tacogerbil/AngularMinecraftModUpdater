/** Where a mod file was published. */
export type Site = 'modrinth' | 'curseforge';

/** Result of comparing the newest file of both sites. */
export interface SiteComparison {
  /** Site the card uses by default. */
  defaultSite: Site;
  /** Site that is clearly newer (more than the tie window), if any. */
  newerSite: Site | null;
  /** Absolute difference in milliseconds. */
  differenceMs: number;
}

const DAY_MS = 86_400_000;
/** Within this window two releases count as the same time: Modrinth wins. */
export const TIE_WINDOW_MS = DAY_MS;

/** Newest of the given dates as a timestamp; null when there are none. */
export function newestTimestamp(
  dates: ReadonlyArray<string | Date>
): number | null {
  const stamps = dates
    .map((d) => new Date(d).getTime())
    .filter((t) => !Number.isNaN(t));
  return stamps.length ? Math.max(...stamps) : null;
}

/**
 * Compares the newest file of both sites.
 * Returns null when one site has no file (nothing to compare).
 * Default pick is the newer site; ties (within one day) go to Modrinth.
 */
export function compareSites(
  modrinthNewest: number | null,
  curseforgeNewest: number | null
): SiteComparison | null {
  if (modrinthNewest == null || curseforgeNewest == null) return null;
  const delta = curseforgeNewest - modrinthNewest;
  const differenceMs = Math.abs(delta);
  if (differenceMs <= TIE_WINDOW_MS) {
    return { defaultSite: 'modrinth', newerSite: null, differenceMs };
  }
  const newerSite: Site = delta > 0 ? 'curseforge' : 'modrinth';
  return { defaultSite: newerSite, newerSite, differenceMs };
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Short span like "12 days", "3 months", "1 year". */
export function formatSpan(differenceMs: number): string {
  const days = Math.max(1, Math.floor(differenceMs / DAY_MS));
  if (days < 30) return plural(days, 'day');
  if (days < 365) return plural(Math.floor(days / 30), 'month');
  return plural(Math.floor(days / 365), 'year');
}

const SITE_NAMES: Record<Site, string> = {
  modrinth: 'Modrinth',
  curseforge: 'CurseForge'
};

export function siteName(site: Site): string {
  return SITE_NAMES[site];
}

/** Badge text such as "Newer on CurseForge (+3 months)"; null when no site is newer. */
export function describeComparison(c: SiteComparison): string | null {
  if (!c.newerSite) return null;
  return `Newer on ${siteName(c.newerSite)} (+${formatSpan(c.differenceMs)})`;
}

export function otherSite(site: Site): Site {
  return site === 'modrinth' ? 'curseforge' : 'modrinth';
}

/** The part of a result card that can show files from either site. */
export interface SiteSwitchable<V> {
  versions: V[];
  site?: Site;
  alternative?: { site: Site; versions: V[] };
}

/**
 * Swaps the card's files with the other site's files.
 * Returns the new `versions`, `site` and `alternative`; no-op without an alternative.
 */
export function swapSite<V>(
  mod: SiteSwitchable<V>
): Pick<SiteSwitchable<V>, 'versions' | 'site' | 'alternative'> {
  if (!mod.alternative || !mod.site) {
    return {
      versions: mod.versions,
      site: mod.site,
      alternative: mod.alternative
    };
  }
  return {
    versions: mod.alternative.versions,
    site: mod.alternative.site,
    alternative: { site: mod.site, versions: mod.versions }
  };
}
