import { toProxiedUrl } from './cdn-proxy';

describe('toProxiedUrl', () => {
  it('rewrites both CurseForge CDN hosts', () => {
    expect(
      toProxiedUrl('https://edge.forgecdn.net/files/8845/882/a%20b.jar')
    ).toBe('/cdn/forgecdn/files/8845/882/a%20b.jar');
    expect(
      toProxiedUrl('https://mediafilez.forgecdn.net/files/1/002/x.jar')
    ).toBe('/cdn/forgecdn/files/1/002/x.jar');
  });

  it('leaves other urls alone', () => {
    const url = 'https://cdn.modrinth.com/data/a/versions/b/c.jar';
    expect(toProxiedUrl(url)).toBe(url);
    expect(toProxiedUrl('https://evil.example/forgecdn.net/x')).toBe(
      'https://evil.example/forgecdn.net/x'
    );
    expect(toProxiedUrl('not a url')).toBe('not a url');
  });
});
