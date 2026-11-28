import {
  compareSites,
  describeComparison,
  formatSpan,
  newestTimestamp,
  swapSite
} from './site-compare';

const DAY = 86_400_000;
const T0 = Date.parse('2026-01-01T00:00:00Z');

describe('site-compare', () => {
  it('newestTimestamp picks the latest and ignores bad dates', () => {
    expect(
      newestTimestamp(['2026-01-01T00:00:00Z', '2026-03-01T00:00:00Z', 'x'])
    ).toBe(Date.parse('2026-03-01T00:00:00Z'));
    expect(newestTimestamp([])).toBeNull();
  });

  it('picks CurseForge when it is clearly newer', () => {
    const c = compareSites(T0, T0 + 90 * DAY)!;
    expect(c.defaultSite).toBe('curseforge');
    expect(c.newerSite).toBe('curseforge');
    expect(describeComparison(c)).toBe('Newer on CurseForge (+3 months)');
  });

  it('picks Modrinth when it is clearly newer', () => {
    const c = compareSites(T0 + 12 * DAY, T0)!;
    expect(c.defaultSite).toBe('modrinth');
    expect(describeComparison(c)).toBe('Newer on Modrinth (+12 days)');
  });

  it('tie within one day goes to Modrinth with no badge', () => {
    const c = compareSites(T0, T0 + DAY / 2)!;
    expect(c.defaultSite).toBe('modrinth');
    expect(describeComparison(c)).toBeNull();
    const c2 = compareSites(T0, T0 + DAY)!;
    expect(c2.defaultSite).toBe('modrinth');
  });

  it('returns null when only one site has a file', () => {
    expect(compareSites(T0, null)).toBeNull();
    expect(compareSites(null, T0)).toBeNull();
    expect(compareSites(null, null)).toBeNull();
  });

  it('formats spans', () => {
    expect(formatSpan(2 * DAY)).toBe('2 days');
    expect(formatSpan(31 * DAY)).toBe('1 month');
    expect(formatSpan(800 * DAY)).toBe('2 years');
  });
});

describe('swapSite', () => {
  it('swaps files and sites, and swaps back', () => {
    const mod = {
      versions: ['m1'],
      site: 'modrinth' as const,
      alternative: { site: 'curseforge' as const, versions: ['c1'] }
    };
    const once = swapSite(mod);
    expect(once.versions).toEqual(['c1']);
    expect(once.site).toBe('curseforge');
    const twice = swapSite(once);
    expect(twice.versions).toEqual(['m1']);
    expect(twice.site).toBe('modrinth');
  });

  it('is a no-op without an alternative', () => {
    const mod = { versions: ['m1'], site: 'modrinth' as const };
    expect(swapSite(mod).versions).toEqual(['m1']);
  });
});
