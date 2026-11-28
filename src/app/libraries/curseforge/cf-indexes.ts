import { ModFileIndex, ModLoaderType } from './types.curseforge';

/**
 * Keeps the file indexes whose loader is accepted.
 * @param indexes `latestFilesIndexes` of a CurseForge mod
 * @param isLoaderValid Decides if a CurseForge loader is usable (pure predicate)
 */
export function filterIndexesByLoader(
  indexes: ModFileIndex[],
  isLoaderValid: (loader: ModLoaderType) => boolean
): ModFileIndex[] {
  return indexes.filter((index) => isLoaderValid(index.modLoader));
}

/** Keeps the file indexes for exactly the given Minecraft version ("1.21.1" must not match "1.21.10"). */
export function filterIndexesByVersion(
  indexes: ModFileIndex[],
  mcVersion: string
): ModFileIndex[] {
  return indexes.filter((index) => index.gameVersion === mcVersion);
}
