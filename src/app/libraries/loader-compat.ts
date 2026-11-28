import { Loader } from '../services/loader.service';

/** Last Minecraft version where NeoForge still loads Forge mods. */
const NEOFORGE_FORGE_COMPAT_LAST = [1, 20, 1];

/**
 * Loaders whose mods run on the selected loader for a Minecraft version.
 * Quilt loads Fabric mods. NeoForge loads Forge mods only up to 1.20.1;
 * from 1.20.2 the two diverged and Forge builds no longer work.
 */
export function compatibleLoaders(
  selected: Loader,
  mcVersion: string
): Loader[] {
  if (selected === Loader.quilt) return [Loader.quilt, Loader.fabric];
  if (selected === Loader.neoforge && neoforgeLoadsForge(mcVersion)) {
    return [Loader.neoforge, Loader.forge];
  }
  return [selected];
}

/** True for Minecraft versions up to and including 1.20.1. */
export function neoforgeLoadsForge(mcVersion: string): boolean {
  const parts = mcVersion.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < NEOFORGE_FORGE_COMPAT_LAST.length; i++) {
    const diff = (parts[i] ?? 0) - NEOFORGE_FORGE_COMPAT_LAST[i];
    if (diff !== 0) return diff < 0;
  }
  return true;
}
