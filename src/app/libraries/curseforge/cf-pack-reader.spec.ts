import JSZip from 'jszip';
import { readCurseforgeManifest } from './cf-pack-reader';

const cfJson = JSON.stringify({
  manifestType: 'minecraftModpack',
  name: 'Pack',
  version: '1',
  minecraft: { version: '1.21.1' },
  files: [{ projectID: 1, fileID: 2, required: true }]
});

const bytes = (text: string) =>
  new TextEncoder().encode(text).buffer as ArrayBuffer;

describe('readCurseforgeManifest', () => {
  it('reads a bare manifest.json', async () => {
    const manifest = await readCurseforgeManifest(bytes(cfJson), true);
    expect(manifest?.files).toEqual([
      { projectID: 1, fileID: 2, required: true }
    ]);
  });

  it('reads a zip with manifest.json at its root', async () => {
    const zip = new JSZip()
      .file('manifest.json', cfJson)
      .file('overrides/a.txt', 'x');
    const buffer = await zip.generateAsync({ type: 'arraybuffer' });
    expect((await readCurseforgeManifest(buffer, false))?.name).toBe('Pack');
  });

  it('ignores a manifest that is not at the zip root', async () => {
    const zip = new JSZip().file('pack/manifest.json', cfJson);
    const buffer = await zip.generateAsync({ type: 'arraybuffer' });
    expect(await readCurseforgeManifest(buffer, false)).toBeNull();
  });

  it('returns null for Modrinth json, resource pack zips and garbage', async () => {
    expect(
      await readCurseforgeManifest(
        bytes('{"formatVersion":1,"files":[]}'),
        true
      )
    ).toBeNull();
    const zip = new JSZip().file('pack.mcmeta', '{}');
    expect(
      await readCurseforgeManifest(
        await zip.generateAsync({ type: 'arraybuffer' }),
        false
      )
    ).toBeNull();
    expect(await readCurseforgeManifest(bytes('nope'), false)).toBeNull();
    expect(await readCurseforgeManifest(bytes('nope'), true)).toBeNull();
  });
});
