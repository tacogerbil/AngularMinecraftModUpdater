import JSZip from 'jszip';
import { parseFabricJson } from './parse-fabric-json';
import { parseModsToml } from './parse-mods-toml';
import { JarRequirements } from './requirements.types';

const METADATA_FILES: { path: string; parse: typeof parseModsToml }[] = [
  { path: 'META-INF/neoforge.mods.toml', parse: parseModsToml },
  { path: 'META-INF/mods.toml', parse: parseModsToml },
  { path: 'fabric.mod.json', parse: parseFabricJson },
  { path: 'quilt.mod.json', parse: parseFabricJson }
];

/**
 * Reads the requirements a jar declares from its metadata file.
 *
 * @param buffer The jar's bytes.
 * @returns The requirements, or null if the jar has none of the known
 *   metadata files. Throws if the bytes are not a zip.
 */
export async function readJarRequirements(
  buffer: ArrayBuffer
): Promise<JarRequirements | null> {
  const zip = await new JSZip().loadAsync(buffer);
  for (const { path, parse } of METADATA_FILES) {
    const file = zip.file(path);
    if (file) return parse(await file.async('string'), path);
  }
  return null;
}
