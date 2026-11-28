import JSZip from 'jszip';
import {
  CurseforgeManifest,
  isCurseforgeManifest,
  parseCurseforgeManifest
} from './cf-pack';

/**
 * Reads a CurseForge pack manifest from a dropped file's bytes.
 *
 * @param buffer The file content.
 * @param isJson True if the file is a bare `manifest.json`, false if it is a
 *   zip that has `manifest.json` at its root.
 * @returns The manifest, or null if the file is not a CurseForge pack
 *   (detected by `manifestType`, never by file name). Never throws.
 */
export async function readCurseforgeManifest(
  buffer: ArrayBuffer,
  isJson: boolean
): Promise<CurseforgeManifest | null> {
  try {
    const text = isJson
      ? new TextDecoder().decode(buffer)
      : await readRootManifestText(buffer);
    if (text === null) return null;
    const json = JSON.parse(text);
    return isCurseforgeManifest(json) ? parseCurseforgeManifest(json) : null;
  } catch {
    return null;
  }
}

async function readRootManifestText(
  buffer: ArrayBuffer
): Promise<string | null> {
  const zip = await new JSZip().loadAsync(buffer);
  const manifest = zip.file('manifest.json');
  return manifest ? manifest.async('string') : null;
}
