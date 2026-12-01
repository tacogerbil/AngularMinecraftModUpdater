import JSZip from 'jszip';
import { readJarRequirements } from './jar-requirements';
import { parseFabricJson } from './parse-fabric-json';
import { parseModsToml } from './parse-mods-toml';
import { requirementLines } from './requirements-label';

const NEOFORGE = `
modLoader="javafml"
loaderVersion="[4,)" # language loader
license="MIT"

[[mods]]
modId="examplemod"

[[dependencies.examplemod]]
    modId="neoforge"
    type="required"
    versionRange="[21.1.77,)"
    ordering="NONE"
    side="BOTH"

[[dependencies.examplemod]]
    modId="minecraft"
    type="required"
    versionRange="[1.21.1,1.21.2)"

[[dependencies.examplemod]]
    modId="create"
    type="required"
    versionRange="[6.0.0,)"

[[dependencies.examplemod]]
    modId="jei"
    type="optional"
    versionRange="\${jei_range}"

[[dependencies.examplemod]]
    modId="badmod"
    type="incompatible"
    versionRange="*"

[[dependencies.examplemod]]
    modId="meh"
    type="discouraged"
    versionRange="[1,2)"
`;

const FORGE = `
loaderVersion="[47,)"
[[dependencies.examplemod]]
    modId="forge"
    mandatory=true
    versionRange="[47.1.0,)"
[[dependencies.examplemod]]
    modId="minecraft"
    mandatory=true
    versionRange="[1.20.1,1.21)"
[[dependencies.examplemod]]
    modId="sodium"
    mandatory=true
    versionRange=">=0.6"
[[dependencies.examplemod]]
    modId="curios"
    mandatory=false
    versionRange="[5,)"
`;

describe('parseModsToml', () => {
  it('reads neoforge types, loader, minecraft and mod deps', () => {
    const r = parseModsToml(NEOFORGE, 'META-INF/neoforge.mods.toml');
    expect(r.languageLoader).toBe('[4,)');
    expect(r.loader).toEqual({ name: 'NeoForge', range: '[21.1.77,)' });
    expect(r.minecraft).toBe('[1.21.1,1.21.2)');
    expect(r.mods).toEqual([
      { id: 'create', range: '[6.0.0,)', kind: 'required' },
      { id: 'jei', range: '${jei_range}', kind: 'optional' },
      { id: 'badmod', range: '*', kind: 'incompatible' },
      { id: 'meh', range: '[1,2)', kind: 'discouraged' }
    ]);
  });

  it('reads forge mandatory true/false', () => {
    const r = parseModsToml(FORGE, 'META-INF/mods.toml');
    expect(r.loader).toEqual({ name: 'Forge', range: '[47.1.0,)' });
    expect(r.minecraft).toBe('[1.20.1,1.21)');
    expect(r.mods).toEqual([
      { id: 'sodium', range: '>=0.6', kind: 'required' },
      { id: 'curios', range: '[5,)', kind: 'optional' }
    ]);
  });

  it('handles quoted mod ids in headers and empty input', () => {
    const r = parseModsToml(
      '[[dependencies."my.mod"]]\nmodId="x"\nversionRange="1"',
      'f'
    );
    expect(r.mods).toEqual([{ id: 'x', range: '1', kind: 'required' }]);
    expect(parseModsToml('', 'f')).toEqual({ source: 'f', mods: [] });
  });
});

describe('parseFabricJson', () => {
  it('reads string and array ranges, breaks, skips java', () => {
    const json = JSON.stringify({
      depends: {
        fabricloader: '>=0.15.0',
        minecraft: ['1.21', '1.21.1'],
        java: '>=21',
        'fabric-api': '*',
        sodium: '>=0.6'
      },
      breaks: { optifine: '*' }
    });
    const r = parseFabricJson(json, 'fabric.mod.json');
    expect(r.loader).toEqual({ name: 'Fabric Loader', range: '>=0.15.0' });
    expect(r.minecraft).toBe('1.21 || 1.21.1');
    expect(r.mods).toEqual([
      { id: 'fabric-api', range: '*', kind: 'required' },
      { id: 'sodium', range: '>=0.6', kind: 'required' },
      { id: 'optifine', range: '*', kind: 'incompatible' }
    ]);
  });

  it('reads quilt depends objects and survives bad json', () => {
    const json = JSON.stringify({
      quilt_loader: {
        depends: [
          { id: 'quilt_loader', versions: '>=0.26' },
          { id: 'minecraft', versions: '1.20.1' },
          { id: 'lib', versions: ['1', '2'], optional: true },
          'plain'
        ]
      }
    });
    const r = parseFabricJson(json, 'quilt.mod.json');
    expect(r.loader?.name).toBe('Quilt Loader');
    expect(r.minecraft).toBe('1.20.1');
    expect(r.mods).toEqual([
      { id: 'lib', range: '1 || 2', kind: 'optional' },
      { id: 'plain', range: '*', kind: 'required' }
    ]);
    expect(parseFabricJson('{nope', 'f')).toEqual({ source: 'f', mods: [] });
  });
});

describe('requirementLines', () => {
  it('formats groups and skips empty ones', () => {
    const r = parseModsToml(FORGE, 'META-INF/mods.toml');
    expect(requirementLines(r)).toEqual([
      { label: 'Forge', text: '[47.1.0,)' },
      { label: 'Language loader', text: '[47,)' },
      { label: 'Minecraft', text: '[1.20.1,1.21)' },
      { label: 'Required', text: 'sodium >=0.6' },
      { label: 'Optional', text: 'curios [5,)' }
    ]);
  });
});

describe('readJarRequirements', () => {
  async function jar(files: Record<string, string>): Promise<ArrayBuffer> {
    const zip = new JSZip();
    for (const [name, body] of Object.entries(files)) zip.file(name, body);
    return zip.generateAsync({ type: 'arraybuffer' });
  }

  it('prefers neoforge.mods.toml and falls back to fabric.mod.json', async () => {
    const both = await jar({
      'META-INF/neoforge.mods.toml': NEOFORGE,
      'fabric.mod.json': '{}'
    });
    expect((await readJarRequirements(both))?.source).toBe(
      'META-INF/neoforge.mods.toml'
    );
    const fabric = await jar({ 'fabric.mod.json': '{"depends":{"a":"1"}}' });
    expect((await readJarRequirements(fabric))?.mods.length).toBe(1);
  });

  it('returns null when no metadata file exists', async () => {
    expect(await readJarRequirements(await jar({ 'x.txt': 'hi' }))).toBeNull();
  });
});

describe('loadRequirements', () => {
  const fakeFetch = (res: Partial<Response>) =>
    (() => Promise.resolve(res as Response)) as unknown as typeof fetch;

  it('reports http errors and non-zip bodies', async () => {
    const { loadRequirements } = await import('./requirements-loader');
    expect(
      await loadRequirements(
        'https://x/a.jar',
        fakeFetch({ ok: false, status: 403 })
      )
    ).toEqual({ status: 'error', message: 'Download failed (403).' });
    const bad = fakeFetch({
      ok: true,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(4))
    });
    expect((await loadRequirements('https://x/a.jar', bad)).status).toBe(
      'error'
    );
  });
});
